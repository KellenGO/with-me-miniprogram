/**
 * 数据层：所有数据读写都走这里，页面代码不直接碰数据库。
 *
 * 两种模式：
 * - **云模式**：云开发可用时，数据存云数据库，两个人看到的是同一份。
 * - **本地模式**：云不可用时，自动退回 wx.storage，单人单机可用。
 *
 * 页面代码不用关心当前是哪种模式，接口完全一样。
 *
 * ---------------------------------------------------------------------
 * 关于「怎么判断云到底能不能用」
 *
 * 踩过的坑：`wx.cloud.init()` 只是**注册**，它不会验证环境是否真的可用。
 * 云开发没开通、环境 ID 写错、集合没建 —— init 都照样"成功"。
 * 于是 _cloudOk 变成 true，页面走云端分支，结果每次读写都失败，
 * 用户看到的是「没存上」，却不知道是根本没接上云。
 *
 * 所以现在改成 **第一次真正读写时探测一次**：
 * 真能用才切到云端，不行就退回本地，保证「至少能存住」。
 * ---------------------------------------------------------------------
 */

const APP_ID = 'main'; // 单对情侣，固定值
const LOCAL_KEY = 'couple_local_state';

const periods = require('./periods.js');
const status = require('./status.js');

/** @type {any} 懒加载 db 实例 */
let _db = null;
/**
 * 云开发是否真的可用。
 * null = 还没探测过；true = 验证可用；false = 不可用，走本地。
 */
let _cloudOk = null;

/** 仅文档缺失可视为云可用，不能把环境或集合缺失误判为成功。 */
function isMissingDocument(error) {
  const msg = String(error && (error.errMsg || error.message) || '').replace(/^[\w.]+:fail\s*/i, '');
  if (/collection|environment|\benv\b/i.test(msg)) return false;
  return /document.*(?:not exist|does not exist|not found)|cannot find document/i.test(msg);
}

/** 取数据库实例；没初始化云开发时给出明确报错。 */
function db() {
  if (_db === null) {
    if (!wx.cloud) {
      throw new Error('当前基础库不支持云开发');
    }
    _db = wx.cloud.database();
  }
  return _db;
}

/**
 * 初始化云开发。只是注册，不代表真的能用 —— 见文件头说明。
 * 真正的可用性判断在 ensureMode() 里做。
 *
 * @param {string} [env]
 * @returns {boolean}
 */
function initCloud(env) {
  try {
    if (!wx.cloud) {
      console.warn('[cloud] 基础库不支持云开发，改用本地存储');
      _cloudOk = false;
      return false;
    }
    wx.cloud.init({ env: env || undefined, traceUser: true });
    // 先记「待验证」，等第一次读写时探明
    _cloudOk = null;
    return true;
  } catch (error) {
    console.warn('[cloud] 云开发初始化失败，改用本地存储', error);
    _cloudOk = false;
    return false;
  }
}

/**
 * 确保已经判断过用哪种模式。
 *
 * 探测方式：读一次 couple/main。能读到、或者报「文档不存在」，
 * 都说明云数据库是通的（只是还没数据）；报别的错（无环境、无权限、
 * 集合不存在）就说明云不可用，退回本地。
 */
async function ensureMode() {
  if (_cloudOk !== null) return _cloudOk;

  try {
    await db().collection('couple').doc(APP_ID).get();
    _cloudOk = true;
    return true;
  } catch (error) {
    const msg = String((error && (error.errMsg || error.message)) || '');
    // 「文档不存在」是正常的：云是通的，只是还没有这条记录
    const docMissing = isMissingDocument(error);

    if (docMissing) {
      _cloudOk = true;
      return true;
    }

    console.warn('[cloud] 云数据库不可用，改用本地存储：', msg);
    _cloudOk = false;
    return false;
  }
}

/**
 * 云到底是不是真的在用。
 * 注意这是同步接口，探测是异步的，所以没探测过时返回 false（保守）。
 */
function isCloudReady() {
  return _cloudOk === true;
}

/** 生成短 id。 */
function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

const DEFAULT_PROFILE = {
  momoName: '我',
  taName: 'Ta',
  startDate: new Date().toISOString().slice(0, 10),
  momoAvatar: '',
  taAvatar: '',
  momoBio: '',
  taBio: '',
  statusMomo: { kind: 'idle', text: '', at: 0 },
  statusTa: { kind: 'idle', text: '', at: 0 },
  statusAutoMomo: status.defaultAutoConfig(),
  statusAutoTa: status.defaultAutoConfig(),
  /**
   * 两个人的作息是分开的：节数、每节时长都不一样。
   * 每项是 { start, end }，单位是从 0 点算起的分钟数。
   */
  scheduleMomo: periods.defaultSchedule('momo'),
  scheduleTa: periods.defaultSchedule('ta'),
};

/**
 * 把 profile 洗成页面能直接用的形状。
 *
 * 兼容老数据：以前只有一个 periods 数组，遇到这种就按人补默认作息。
 *
 * @param {any} raw
 */
function normalizeProfile(raw) {
  const base = JSON.parse(JSON.stringify(DEFAULT_PROFILE));
  const src = raw || {};
  const out = Object.assign(base, src);
  out.scheduleMomo = periods.normalize(src.scheduleMomo, 'momo');
  out.scheduleTa = periods.normalize(src.scheduleTa, 'ta');
  out.statusAutoMomo = status.normalizeAutoConfig(src.statusAutoMomo);
  out.statusAutoTa = status.normalizeAutoConfig(src.statusAutoTa);
  out.momoBio = src.momoBio !== undefined ? String(src.momoBio).trim().slice(0, 32) : '';
  out.taBio = src.taBio !== undefined ? String(src.taBio).trim().slice(0, 32) : '';
  delete out.periods; // 老字段
  return out;
}

// ---------------- 本地存储实现 ----------------

/** 读本地整份数据。 */
function localRead() {
  try {
    return wx.getStorageSync(LOCAL_KEY) || {};
  } catch (error) {
    console.warn('[store] 读本地失败', error);
    return {};
  }
}

/** 写本地整份数据。 */
function localWrite(data) {
  try {
    wx.setStorageSync(LOCAL_KEY, data);
  } catch (error) {
    console.error('[store] 写本地失败', error);
    throw error;
  }
}

// ---------------- 对外接口 ----------------

/**
 * 读小屋文档。不存在时返回默认值。
 *
 * @returns {Promise<any>}
 */
async function loadProfile() {
  const cloud = await ensureMode();

  if (!cloud) {
    const local = localRead();
    return normalizeProfile(local.profile);
  }

  try {
    const res = await db().collection('couple').doc(APP_ID).get();
    const data = res && res.data;
    if (!data) return normalizeProfile(null);
    return normalizeProfile(data);
  } catch (error) {
    const msg = String((error && (error.errMsg || error.message)) || '');
    // 文档不存在是正常的（还没存过），用默认值
    if (msg.indexOf('not exist') >= 0 || msg.indexOf('cannot find') >= 0) {
      return normalizeProfile(null);
    }
    // 其他错误说明云中途不可用了，退回本地别让页面崩
    console.warn('[store] 读云端小屋失败，改用本地：', msg);
    _cloudOk = false;
    return normalizeProfile(localRead().profile);
  }
}

/**
 * 保存小屋文档。
 *
 * @param {any} profile
 */
async function saveProfile(profile) {
  const payload = Object.assign({}, profile, { _updatedAt: Date.now() });
  delete payload._id;
  delete payload._openid;

  const cloud = await ensureMode();

  if (!cloud) {
    const local = localRead();
    local.profile = payload;
    localWrite(local);
    return;
  }

  const col = db().collection('couple');
  try {
    const res = await col.doc(APP_ID).update({ data: payload });
    // stats.updated 为 0 说明文档还不存在，补建一条
    if (res && res.stats && res.stats.updated === 0) {
      await col.add({ data: Object.assign({ _id: APP_ID }, payload) });
    }
  } catch (error) {
    const msg = String((error && (error.errMsg || error.message)) || '');
    const notExist =
      msg.indexOf('not exist') >= 0 ||
      msg.indexOf('does not exist') >= 0 ||
      msg.indexOf('-1') >= 0;
    if (!notExist) {
      // 云端存不了，至少存本地，别让用户白改一遍
      console.warn('[store] 云端保存失败，改存本地：', msg);
      _cloudOk = false;
      const local = localRead();
      local.profile = payload;
      localWrite(local);
      return;
    }
    await col.add({ data: Object.assign({ _id: APP_ID }, payload) });
  }
}

/**
 * 读某个集合的全部数据。
 *
 * @param {string} name 集合名
 * @returns {Promise<any[]>}
 */
async function fetchAll(name) {
  const cloud = await ensureMode();

  if (!cloud) {
    const local = localRead();
    const list = local[name] || [];
    return list.slice().sort(function (a, b) {
      return (b._createdAt || 0) - (a._createdAt || 0);
    });
  }

  try {
    const col = db().collection(name);
    const PAGE = 20;
    let out = [];
    let skip = 0;
    for (;;) {
      const res = await col
        .where({ coupleId: APP_ID })
        .skip(skip)
        .limit(PAGE)
        .orderBy('_createdAt', 'desc')
        .get();
      out = out.concat(res.data || []);
      if (!res.data || res.data.length < PAGE) break;
      skip += PAGE;
      if (skip > 1000) break;
    }
    return out;
  } catch (error) {
    console.warn('[store] 读集合 ' + name + ' 失败：', error && (error.errMsg || error.message));
    return [];
  }
}

/**
 * 往集合里加一条。
 *
 * @param {string} name
 * @param {object} data
 */
async function addItem(name, data) {
  const payload = Object.assign({}, data, { coupleId: APP_ID, _createdAt: Date.now() });
  const cloud = await ensureMode();

  if (!cloud) {
    const local = localRead();
    const list = local[name] || [];
    const item = Object.assign({ _id: newId() }, payload);
    list.push(item);
    local[name] = list;
    localWrite(local);
    return item;
  }

  try {
    const res = await db().collection(name).add({ data: payload });
    return Object.assign({ _id: res._id }, payload);
  } catch (error) {
    // 已在云模式时不可假装保存成功：本地记录不会出现在云端列表中。
    console.warn('[store] 云端写入失败：', error && (error.errMsg || error.message));
    throw error;
  }
}

/**
 * 改一条。
 *
 * @param {string} name
 * @param {string} id
 * @param {object} data
 */
async function updateItem(name, id, data) {
  const payload = Object.assign({}, data, { _updatedAt: Date.now() });
  delete payload._id;
  const cloud = await ensureMode();

  if (!cloud) {
    const local = localRead();
    const list = local[name] || [];
    const idx = list.findIndex(function (x) {
      return x._id === id;
    });
    if (idx >= 0) list[idx] = Object.assign({}, list[idx], payload);
    local[name] = list;
    localWrite(local);
    return;
  }

  try {
    await db().collection(name).doc(id).update({ data: payload });
  } catch (error) {
    console.warn('[store] 云端更新失败：', error && (error.errMsg || error.message));
    throw error;
  }
}

/**
 * 删一条。
 *
 * @param {string} name
 * @param {string} id
 */
async function removeItem(name, id) {
  const cloud = await ensureMode();

  if (!cloud) {
    const local = localRead();
    local[name] = (local[name] || []).filter(function (x) {
      return x._id !== id;
    });
    localWrite(local);
    return;
  }

  try {
    await db().collection(name).doc(id).remove();
  } catch (error) {
    console.warn('[store] 云端删除失败：', error && (error.errMsg || error.message));
  }
}

module.exports = {
  APP_ID: APP_ID,
  DEFAULT_PROFILE: DEFAULT_PROFILE,
  initCloud: initCloud,
  ensureMode: ensureMode,
  isCloudReady: isCloudReady,
  newId: newId,
  normalizeProfile: normalizeProfile,
  loadProfile: loadProfile,
  saveProfile: saveProfile,
  fetchAll: fetchAll,
  addItem: addItem,
  updateItem: updateItem,
  removeItem: removeItem,
};
