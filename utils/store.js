/**
 * 数据层：所有数据读写都走这里，页面代码不直接碰数据库。
 *
 * 三种运行路径：
 * - **云函数模式（正式/体验真机）**：通过 coupleSync 云函数按 OPENID 识别身份与 coupleId，
 *   实现「我 / Ta」视角自动映射以及多对情侣数据的严格隔离。
 * - **直连数据库兼容模式**：仅当测试 mock 只提供 wx.cloud.database 时使用。
 * - **本地模式**：云不可用时退回 wx.storage，单人单机可用。
 */

const APP_ID = 'main'; // 本地与兼容测试用固定标识
const DEFAULT_CLOUD_ENV = 'cloud1-d8gqi5is99e70295c';
const LOCAL_KEY = 'couple_local_state';
const PAIR_ENTERED_PREFIX = 'pair_entered_';
const MESSAGE_SEEN_PREFIX = 'message_seen_at_';
const MEDIA_URL_TTL_MS = 8 * 60 * 1000;

const periods = require('./periods.js');
const status = require('./status.js');
const theme = require('./theme.js');
const time = require('./time.js');
const timeline = require('./timeline.js');
const journalDiy = require('./journal-diy.js');
const courseWeeks = require('./course-weeks.js');
const courseColors = require('./course-colors.js');
const ledgerIcons = require('./ledger-icons.js');

/** @type {any} 懒加载 db 实例 */
let _db = null;
/**
 * 云开发是否真的可用。
 * null = 还没探测过；true = 验证可用；false = 不可用，走本地。
 */
let _cloudOk = null;
let _modeProbe = null;
let _cloudError = '';
let _localBypass = false;
let readScope = 0;
let supportsTimelineLookup = true;
const mediaUrlCache = new Map();
const inFlightReads = new Map();
const pendingCreates = new Map();
const PROFILE_READ = 'profile';
let _session = {
  paired: false,
  partnerJoined: false,
  coupleId: '',
  inviteCode: '',
  role: '',
  profile: null,
};

function useCloudFn() {
  return Boolean(wx.cloud && typeof wx.cloud.callFunction === 'function');
}

function friendlyCloudError(error) {
  const msg = String((error && (error.errMsg || error.message)) || '');
  if (/function.*not found|FunctionName.*not found|-501000/i.test(msg)) {
    return '请先上传并部署云函数 coupleSync';
  }
  if (/collection.*not exist|-502005/i.test(msg)) {
    return '请先在云开发控制台创建数据集合';
  }
  if (/environment|\benv\b/i.test(msg)) {
    return '云环境未就绪，请检查环境 ID';
  }
  if (/timeout|network|网络|超时/i.test(msg)) {
    return '网络异常，请重试';
  }
  return '云端暂不可用';
}

/** 仅文档缺失可视为云可用，不能把环境或集合缺失误判为成功。 */
function isMissingDocument(error) {
  const msg = String((error && (error.errMsg || error.message)) || '').replace(/^[\w.]+:fail\s*/i, '');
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

async function callCloud(action, data) {
  if (!useCloudFn()) throw new Error('云端内容需要连接配对服务');
  let res;
  try {
    res = await wx.cloud.callFunction({ name: 'coupleSync', data: Object.assign({ action: action }, data || {}) });
  } catch (error) {
    throw Object.assign(new Error(friendlyCloudError(error) || '云端连接失败，请重试'), { code: 'CLOUD_TRANSPORT' });
  }
  const result = res && res.result;
  if (!result || typeof result !== 'object') {
    throw new Error('云函数返回异常');
  }
  if (result.ok === false) {
    const err = new Error(result.message || '云端请求失败');
    err.code = result.code || 'CLOUD_ERROR';
    throw err;
  }
  return result;
}

async function createCloudRecord(action, data) {
  const content = Object.assign({}, data.data);
  if (data.collection === 'message') delete content.at;
  const key = JSON.stringify([getCoupleId(), action, data.collection || data.operation || '', content]);
  const pending = pendingCreates.get(key);
  const now = Date.now();
  const requestId = pending && now - pending.at < 5 * 60 * 1000 ? pending.requestId : newId() + newId();
  if (pendingCreates.size >= 24) pendingCreates.delete(pendingCreates.keys().next().value);
  pendingCreates.set(key, { requestId, at: now });
  try {
    const result = await callCloud(action, Object.assign({}, data, { requestId }));
    pendingCreates.delete(key);
    return result;
  } catch (error) {
    if (error.code !== 'CLOUD_TRANSPORT') pendingCreates.delete(key);
    throw error;
  }
}

function resetCloudReads() {
  readScope += 1;
  inFlightReads.clear();
  mediaUrlCache.clear();
}

function invalidateCloudRead(key) {
  const read = inFlightReads.get(key);
  if (!read) return;
  read.invalidated = true;
  inFlightReads.delete(key);
}

function checkReadScope(scope) {
  if (scope !== readScope) {
    const error = new Error('配对空间已切换，请重试');
    error.code = 'SPACE_CHANGED';
    throw error;
  }
}

// 只合并同时在途的读请求。请求结束后重新读取，写入会让旧请求补读一次。
function readCloud(key, action, data) {
  const pending = inFlightReads.get(key);
  if (pending) {
    pending.shared = true;
    return pending.promise.then(cloneCloudData);
  }

  const scope = readScope;
  const read = { invalidated: false, shared: false };
  read.promise = callCloud(action, data)
    .then((result) => ({ result }), (error) => ({ error, failed: true }))
    .then(({ result, error, failed }) => {
      checkReadScope(scope);
      if (read.invalidated) return readCloud(key, action, data);
      if (failed) {
        if (key === PROFILE_READ && error && error.code === 'NOT_PAIRED') applySession(null);
        throw error;
      }
      if (key === PROFILE_READ) applySession(cloneCloudData(result));
      return result;
    })
    .finally(() => {
      if (inFlightReads.get(key) === read) inFlightReads.delete(key);
    });
  inFlightReads.set(key, read);
  return read.promise.then((result) => read.shared ? cloneCloudData(result) : result);
}

function cloneCloudData(value) {
  return JSON.parse(JSON.stringify(value));
}

function applySession(res) {
  const coupleId = (res && res.coupleId) || '';
  const role = (res && res.role) || '';
  const spaceChanged = _session.coupleId !== coupleId || _session.role !== role;
  const metaChanged =
    _session.inviteCode !== ((res && res.inviteCode) || '') ||
    _session.partnerJoined !== Boolean(res && res.partnerJoined);
  if (spaceChanged) {
    pendingCreates.clear();
    resetCloudReads();
  } else if (metaChanged) {
    mediaUrlCache.clear();
    inFlightReads.forEach(function (read, key) {
      if (key === PROFILE_READ) return;
      read.invalidated = true;
      inFlightReads.delete(key);
    });
  }
  _session = {
    paired: Boolean(res && res.paired),
    partnerJoined: Boolean(res && res.partnerJoined),
    coupleId: coupleId,
    inviteCode: (res && res.inviteCode) || '',
    role: role,
    serverStorageVerified: Boolean(res && res.serverStorageVerified),
    profile: res && res.profile ? normalizeProfile(res.profile) : null,
  };
  return _session;
}

/**
 * 初始化云开发。只是注册，不代表真的能用。
 *
 * @param {string} [env]
 * @returns {boolean}
 */
function initCloud(env) {
  resetCloudReads();
  supportsTimelineLookup = true;
  try {
    if (!wx.cloud) {
      console.warn('[cloud] 基础库不支持云开发，改用本地存储');
      _cloudOk = false;
      _cloudError = '基础库不支持云开发';
      return false;
    }
    wx.cloud.init({ env: env || DEFAULT_CLOUD_ENV, traceUser: true });
    _cloudOk = null;
    _cloudError = '';
    return true;
  } catch (error) {
    console.warn('[cloud] 云开发初始化失败，改用本地存储', error);
    _cloudOk = false;
    _cloudError = friendlyCloudError(error);
    return false;
  }
}

/**
 * 探测云开发可用性并同步当前配对会话。
 *
 * @param {boolean} [force]
 * @returns {Promise<boolean>}
 */
async function ensureMode(force) {
  if (_modeProbe) return _modeProbe;
  if (!force && _cloudOk !== null) return _cloudOk;
  _modeProbe = probeMode().finally(function () { _modeProbe = null; });
  return _modeProbe;
}

async function probeMode() {
  if (useCloudFn()) {
    try {
      const res = await callCloud('getSession');
      applySession(res);
      _cloudOk = true;
      _cloudError = '';
      return true;
    } catch (error) {
      _cloudError = friendlyCloudError(error);
      resetCloudReads();
      if (_session.paired || ['STORAGE_KEY_UNAVAILABLE', 'STORAGE_DECRYPT_FAILED', 'LEGACY_ENCRYPTED_SPACE'].includes(error.code)) {
        _cloudOk = null;
        throw error;
      }
      console.warn('[cloud] 云函数不可用');
      _cloudOk = false;
      return false;
    }
  }

  try {
    await db().collection('couple').doc(APP_ID).get();
    _cloudOk = true;
    _cloudError = '';
    return true;
  } catch (error) {
    const msg = String((error && (error.errMsg || error.message)) || '');
    const docMissing = isMissingDocument(error);

    if (docMissing) {
      _cloudOk = true;
      _cloudError = '';
      return true;
    }

    console.warn('[cloud] 云数据库不可用，改用本地存储：', msg);
    _cloudOk = false;
    _cloudError = friendlyCloudError(error);
    return false;
  }
}

async function ensureSession(force) {
  const cloudReady = await ensureMode(force);
  return Object.assign(
    {
      cloudReady: cloudReady,
      cloudError: _cloudError,
    },
    _session
  );
}

function isCloudReady() {
  return _cloudOk === true;
}

function getSession() {
  return Object.assign({}, _session);
}

function getCoupleId() {
  return (_session && _session.coupleId) || '';
}

function getInviteCode() {
  return (_session && _session.inviteCode) || '';
}

function isPaired() {
  return Boolean(_session && _session.paired);
}

function getCloudError() {
  return _cloudError;
}

function markSpaceEntered(coupleId) {
  if (!coupleId) return;
  try {
    wx.setStorageSync(PAIR_ENTERED_PREFIX + coupleId, true);
  } catch (e) {
    /* 忽略缓存写入失败 */
  }
}

function hasSpaceEntered(coupleId) {
  if (!coupleId) return false;
  try {
    return Boolean(wx.getStorageSync(PAIR_ENTERED_PREFIX + coupleId));
  } catch (e) {
    return false;
  }
}

function clearSpaceEntered(coupleId) {
  if (!coupleId) return;
  try {
    if (typeof wx.removeStorageSync === 'function') {
      wx.removeStorageSync(PAIR_ENTERED_PREFIX + coupleId);
    } else {
      wx.setStorageSync(PAIR_ENTERED_PREFIX + coupleId, false);
    }
  } catch (e) {
    /* 忽略 */
  }
}

function messageSeenKey(coupleId) {
  return MESSAGE_SEEN_PREFIX + (coupleId || getCoupleId() || APP_ID);
}

function getMessageReadState() {
  let saved;
  try {
    saved = wx.getStorageSync(messageSeenKey());
  } catch (e) {
    /* 本地读取失败时按未读处理 */
  }
  const record = saved && typeof saved === 'object' ? saved : { seenAt: saved };
  return {
    seenAt: Number(record.seenAt) || 0,
    openedIds: new Set(Array.isArray(record.openedIds) ? record.openedIds : []),
  };
}

function getMessageSeenAt() {
  return getMessageReadState().seenAt;
}

function writeMessageReadState(seenAt, openedIds) {
  try {
    const value = openedIds.size ? { seenAt: seenAt, openedIds: Array.from(openedIds) } : seenAt;
    wx.setStorageSync(messageSeenKey(), value);
  } catch (e) {
    /* 忽略 */
  }
}

function setMessageSeenAt(ts) {
  const next = Number(ts) || 0;
  const { seenAt, openedIds } = getMessageReadState();
  if (next > seenAt) writeMessageReadState(next, openedIds);
}

function markMessageRead(id, messages) {
  const { seenAt, openedIds } = getMessageReadState();
  openedIds.add(id);
  let firstUnreadAt = Infinity;
  for (const item of messages) {
    if (!item.mine && item.at > seenAt && !openedIds.has(item._id)) {
      firstUnreadAt = Math.min(firstUnreadAt, item.at);
    }
  }
  // 同一时间的便签都拆开后，才能用时间合并这批已读记录。
  let nextSeenAt = seenAt;
  for (const item of messages) {
    if (!item.mine && item.at < firstUnreadAt) {
      nextSeenAt = Math.max(nextSeenAt, item.at);
      openedIds.delete(item._id);
    }
  }
  writeMessageReadState(nextSeenAt, openedIds);
}

function clearMessageSeenAt(coupleId) {
  if (!coupleId) return;
  try {
    const key = messageSeenKey(coupleId);
    if (typeof wx.removeStorageSync === 'function') {
      wx.removeStorageSync(key);
    } else {
      wx.setStorageSync(key, 0);
    }
  } catch (e) {
    /* 忽略 */
  }
}

function setLocalBypass(enabled) {
  _localBypass = Boolean(enabled);
}

function shouldShowPairGate() {
  if (_localBypass) return false;
  if (!useCloudFn()) return false;
  if (_cloudOk !== true) return false;
  if (!_session.paired) return true;
  if (!_session.partnerJoined && !hasSpaceEntered(_session.coupleId)) return true;
  return false;
}

/** 生成短 id。 */
function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

const DEFAULT_PROFILE = {
  momoName: '我',
  taName: 'Ta',
  startDate: time.formatDate(new Date()),
  momoAvatar: '',
  taAvatar: '',
  momoBio: '',
  taBio: '',
  momoGender: '',
  taGender: '',
  momoTheme: 'oat',
  taTheme: 'rose',
  statusMomo: { kind: 'idle', text: '', at: 0 },
  statusTa: { kind: 'idle', text: '', at: 0 },
  statusAutoMomo: status.defaultAutoConfig(),
  statusAutoTa: status.defaultAutoConfig(),
  scheduleMomo: periods.defaultSchedule('momo'),
  scheduleTa: periods.defaultSchedule('ta'),
  termStartMomo: '',
  termStartTa: '',
};

/**
 * 把 profile 洗成页面能直接用的形状。
 *
 * @param {any} raw
 */
function normalizeProfile(raw) {
  const base = JSON.parse(JSON.stringify(DEFAULT_PROFILE));
  const src = raw || {};
  const isRoleB = src.myRole === 'B';
  const out = Object.assign(base, src);
  out.momoName = src.momoName ? String(src.momoName) : '我';
  out.taName = src.taName ? String(src.taName) : 'Ta';
  out.startDate = time.parseDate(src.startDate) ? src.startDate : time.formatDate(new Date());
  out.momoGender = theme.normalizeGender(src.momoGender);
  out.taGender = theme.normalizeGender(src.taGender);
  out.momoTheme = theme.resolveProfileTheme(src.momoTheme);
  out.momoSkin = theme.resolveSkin(src.momoSkin, Boolean(src.myRole && !src.skinVersion));
  out.taTheme = theme.resolveTheme(src.taTheme, '', theme.getTheme(out.momoTheme).taTint);
  out.scheduleMomo = periods.normalize(src.scheduleMomo, isRoleB ? 'ta' : 'momo');
  out.scheduleTa = periods.normalize(src.scheduleTa, isRoleB ? 'momo' : 'ta');
  out.termStartMomo = courseWeeks.toMondayStr(src.termStartMomo);
  out.termStartTa = courseWeeks.toMondayStr(src.termStartTa);
  out.statusAutoMomo = status.normalizeAutoConfig(src.statusAutoMomo);
  out.statusAutoTa = status.normalizeAutoConfig(src.statusAutoTa);
  out.momoBio = src.momoBio !== undefined ? String(src.momoBio).trim().slice(0, 32) : '';
  out.taBio = src.taBio !== undefined ? String(src.taBio).trim().slice(0, 32) : '';
  delete out.periods;
  return out;
}

// ---------------- 本地存储实现 ----------------

function localRead() {
  try {
    return wx.getStorageSync(LOCAL_KEY) || {};
  } catch (error) {
    console.warn('[store] 读本地失败', error);
    return {};
  }
}

function localWrite(data) {
  try {
    wx.setStorageSync(LOCAL_KEY, data);
  } catch (error) {
    console.error('[store] 写本地失败', error);
    throw error;
  }
}

// ---------------- 配对接口 ----------------

async function createSpace(options) {
  const cloud = await ensureMode();
  if (!cloud || !useCloudFn()) {
    throw new Error(_cloudError || '云端未就绪');
  }
  const res = await callCloud('createSpace', options || {});
  return applySession(res);
}

async function joinSpace(inviteCode) {
  const cloud = await ensureMode();
  if (!cloud || !useCloudFn()) {
    throw new Error(_cloudError || '云端未就绪');
  }
  const res = await callCloud('joinSpace', { inviteCode: inviteCode });
  const session = applySession(res);
  if (session.coupleId) markSpaceEntered(session.coupleId);
  return session;
}

async function regenerateCode() {
  const cloud = await ensureMode();
  if (!cloud || !useCloudFn()) {
    throw new Error(_cloudError || '云端未就绪');
  }
  const res = await callCloud('regenerateCode');
  _session.inviteCode = res.inviteCode || '';
  return _session.inviteCode;
}

async function leaveSpace() {
  const oldCoupleId = getCoupleId();
  const cloud = await ensureMode();
  if (useCloudFn()) {
    if (!cloud) throw new Error(_cloudError || '云端未就绪');
    await callCloud('leaveSpace');
  }
  clearSpaceEntered(oldCoupleId);
  clearMessageSeenAt(oldCoupleId);
  applySession(null);
  mediaUrlCache.clear();
  _localBypass = false;
  return true;
}

function getAlbumPhotoUrls(fileList) {
  return getMediaUrls(fileList);
}

async function getMediaUrls(fileList) {
  const urls = new Map();
  if (!Array.isArray(fileList) || !useCloudFn() || !isCloudReady()) return urls;
  const ids = Array.from(new Set(fileList.filter(id => typeof id === 'string' && id.startsWith('cloud://'))));
  const now = Date.now();
  const missing = ids.filter(function (id) {
    const cached = mediaUrlCache.get(id);
    if (!cached || cached.expireAt <= now) return true;
    urls.set(id, cached.url);
    return false;
  });

  const scope = readScope;
  const requests = [];
  for (let i = 0; i < missing.length; i += 50) {
    const chunk = missing.slice(i, i + 50);
    requests.push(
      readCloud('media:' + JSON.stringify(chunk), 'getMediaUrls', { fileList: chunk })
        .then(function (res) {
          (res.fileList || []).forEach(function (file) {
            if (file && file.status === 0 && typeof file.tempFileURL === 'string' &&
                /^https:\/\//.test(file.tempFileURL)) {
              const rawAge = Number(file.maxAge);
              const cacheFor = Number.isFinite(rawAge) && rawAge > 0
                ? Math.max(0, Math.min(MEDIA_URL_TTL_MS, (rawAge - 30) * 1000))
                : MEDIA_URL_TTL_MS;
              urls.set(file.fileID, file.tempFileURL);
              if (scope === readScope && cacheFor > 0) mediaUrlCache.set(file.fileID, { url: file.tempFileURL, expireAt: Date.now() + cacheFor });
            }
          });
        })
        .catch(function (error) {
          console.warn('[store] 获取媒体链接失败', (error && (error.code || error.message)) || '');
        })
    );
  }
  await Promise.all(requests);
  return scope === readScope ? urls : new Map();
}

function invalidateMediaUrl(fileID) {
  if (typeof fileID === 'string' && fileID) {
    mediaUrlCache.delete(fileID);
  }
}

async function deleteCloudFiles(fileList) {
  if (!Array.isArray(fileList) || fileList.length === 0) return;
  const cloud = await ensureMode();
  if (!cloud) return;
  await callCloud('deleteFiles', { fileList: fileList });
}

// ---------------- 对外数据接口 ----------------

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

  const res = await readCloud(PROFILE_READ, 'loadProfile');
  return normalizeProfile(res.profile);
}

/**
 * 保存小屋文档。
 *
 * @param {any} profile
 * @param {boolean} [partial] 只更新传入的字段
 * @param {object} [historyEntry] 附加一条状态历史
 */
async function saveProfile(profile, partial, historyEntry) {
  const payload = Object.assign({}, profile, { _updatedAt: Date.now() });
  delete payload._id;
  delete payload._openid;

  const cloud = await ensureMode();

  if (!cloud) {
    const local = localRead();
    const current = local.profile || (partial ? normalizeProfile(null) : {});
    if (historyEntry) payload.statusHistory = status.pushHistory(current.statusHistory, historyEntry);
    local.profile = partial ? Object.assign({}, current, payload) : payload;
    localWrite(local);
    return normalizeProfile(local.profile);
  }

  if (historyEntry) payload.statusHistory = [historyEntry];
  const scope = readScope;
  const res = await callCloud('saveProfile', { profile: payload });
  checkReadScope(scope);
  invalidateCloudRead(PROFILE_READ);
  if (res.profile) {
    _session.profile = normalizeProfile(res.profile);
    return _session.profile;
  }
  return partial ? null : normalizeProfile(payload);
}

async function saveMyStatus(option, note, bgImage) {
  const draft = {};
  if (option) status.applyManualStatus(draft, 'momo', option, note, bgImage);
  else status.clearManualStatus(draft, 'momo');
  const entry = draft.statusHistory && draft.statusHistory[0];
  const saved = await saveProfile({ statusMomo: draft.statusMomo }, true, entry);
  return saved || loadProfile();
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

  if (useCloudFn()) {
    const res = await readCloud('collection:' + name, 'fetchAll', { collection: name });
    return res.list || [];
  }

  if (name !== 'course') throw new Error('云端内容需要连接配对服务');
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
    throw error;
  }
}

async function loadTimelineRecord(id) {
  const cloud = await ensureMode();
  const scope = readScope;
  if (cloud && useCloudFn() && supportsTimelineLookup) {
    try {
      const res = await callCloud('loadTimelineRecord', { id: id });
      checkReadScope(scope);
      return res.item || null;
    } catch (error) {
      checkReadScope(scope);
      if (!error || error.code !== 'UNKNOWN_ACTION') throw error;
      supportsTimelineLookup = false;
    }
  }

  const records = cloud ? await fetchAll('timeline') : localRead().timeline || [];
  checkReadScope(scope);
  const item = records.find(function (entry) { return entry._id === id; });
  return timeline.isVisible(item, Date.now()) ? item : null;
}

/**
 * 往集合里加一条。
 *
 * @param {string} name
 * @param {object} data
 */
async function addItem(name, data) {
  const payload = Object.assign({}, data, { coupleId: getCoupleId() || APP_ID, _createdAt: Date.now() });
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

  if (useCloudFn()) {
    const res = await createCloudRecord('addItem', { collection: name, data: data });
    invalidateCloudRead('collection:' + name);
    return res.item;
  }

  if (name !== 'course') throw new Error('云端内容需要连接配对服务');
  try {
    const res = await db().collection(name).add({ data: payload });
    return Object.assign({ _id: res._id }, payload);
  } catch (error) {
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
    if (idx < 0) throw new Error('记录不存在');
    list[idx] = Object.assign({}, list[idx], payload);
    local[name] = list;
    localWrite(local);
    return;
  }

  if (useCloudFn()) {
    await callCloud('updateItem', { collection: name, id: id, data: data });
    invalidateCloudRead('collection:' + name);
    return;
  }

  if (name !== 'course') throw new Error('云端内容需要连接配对服务');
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

  if (useCloudFn()) {
    await callCloud('removeItem', { collection: name, id: id });
    invalidateCloudRead('collection:' + name);
    return;
  }

  if (name !== 'course') throw new Error('云端内容需要连接配对服务');
  try {
    await db().collection(name).doc(id).remove();
  } catch (error) {
    console.warn('[store] 云端删除失败：', error && (error.errMsg || error.message));
    throw error;
  }
}

function sanitizeFootprintFontId(fontId) {
  return typeof fontId === 'string' && /^[a-z0-9-]{0,24}$/.test(fontId) ? fontId : '';
}

function normalizeLocalFootprintDetails(data) {
  const focus = value => typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(100, value))
    : 50;
  const rawPhotos = Array.isArray(data.photos)
    ? data.photos
    : (data.cover ? [data.cover] : []);
  const list = rawPhotos
    .filter(p => p && typeof p.url === 'string' && p.url)
    .slice(0, 9)
    .map(p => ({ url: p.url, x: focus(p.x), y: focus(p.y) }));
  const mood = typeof data.mood === 'string' ? data.mood.trim().slice(0, 12) : '';
  const pinnedAt = typeof data.pinnedAt === 'number' && Number.isFinite(data.pinnedAt) && data.pinnedAt > 0
    ? Math.floor(data.pinnedAt)
    : 0;
  const templateId = typeof data.templateId === 'string' && /^[a-z0-9-]{1,24}$/.test(data.templateId)
    ? data.templateId
    : '';
  const align = data.align === 'center' ? 'center' : 'left';
  const stickerId = typeof data.stickerId === 'string' && /^[a-z0-9-]{0,36}$/.test(data.stickerId)
    ? data.stickerId
    : '';
  const stickerSide = data.stickerSide === 'left' ? 'left' : 'right';
  const journal = data.journal && typeof data.journal === 'object'
    ? journalDiy.normalize(data.journal)
    : null;
  const voiceUrl = typeof data.voiceUrl === 'string' && data.voiceUrl ? data.voiceUrl : '';
  const rawDur = Number(data.voiceDuration);
  const voiceDuration = voiceUrl && Number.isFinite(rawDur) && rawDur > 0
    ? Math.min(600, Math.round(rawDur))
    : 0;
  const voiceName = voiceUrl && typeof data.voiceName === 'string'
    ? data.voiceName.trim().slice(0, 28)
    : '';
  return {
    place: data.place,
    title: data.place,
    date: data.date,
    photos: list,
    photoUrl: list[0] ? list[0].url : '',
    mood: mood,
    pinnedAt: pinnedAt,
    templateId: templateId,
    align: align,
    stickerId: stickerId,
    stickerSide: stickerSide,
    journal: journal,
    voiceUrl: voiceUrl,
    voiceDuration: voiceDuration,
    voiceName: voiceName,
  };
}

async function mutateFootprint(operation, id, data) {
  const cloud = await ensureMode();
  if (cloud) {
    if (!useCloudFn()) throw new Error('双人足迹需要 coupleSync 云函数');
    const result = await callCloud('mutateFootprint', { operation, id, data });
    invalidateCloudRead('collection:timeline');
    return result;
  }

  const local = localRead();
  const entries = local.timeline || [];
  const payload = data || {};
  const myText = typeof payload.text === 'string' ? payload.text.trim().slice(0, 5000) : '';
  const details = operation === 'create' || operation === 'details'
    ? normalizeLocalFootprintDetails(payload)
    : null;
  if (operation === 'create') {
    const existing = entries.find(entry => entry.kind === 'footprint' && entry.requestId === payload.requestId);
    if (existing) return { ok: true, item: existing };
    const item = Object.assign(details, {
      _id: newId(), _createdAt: Date.now(), kind: 'footprint', who: 'momo',
      requestId: payload.requestId, footprintRevision: 0, canDeleteFootprint: true,
      footprintNotes: { momo: myText, ta: '' },
      footprintFonts: { momo: sanitizeFootprintFontId(payload.fontId), ta: '' },
    });
    local.timeline = entries.concat(item);
    localWrite(local);
    return { ok: true, item };
  }
  const item = entries.find(entry => entry._id === id && entry.kind === 'footprint');
  if (!item) throw new Error('足迹不存在或已删除');
  let retiredPhotos = [];
  if (operation === 'note') {
    item.footprintNotes = Object.assign({}, item.footprintNotes, { momo: myText });
    if (payload.fontId !== undefined) {
      item.footprintFonts = Object.assign({ momo: '', ta: '' }, item.footprintFonts, {
        momo: sanitizeFootprintFontId(payload.fontId),
      });
    }
    localWrite(local);
    return { ok: true };
  }
  if (item.footprintRevision !== payload.revision) {
    throw Object.assign(new Error('足迹已更新，请重新打开'), { code: 'FOOTPRINT_CONFLICT' });
  }
  const prevUrls = [];
  if (Array.isArray(item.photos)) {
    item.photos.forEach(p => { if (p && typeof p.url === 'string' && p.url) prevUrls.push(p.url); });
  }
  if (typeof item.photoUrl === 'string' && item.photoUrl) prevUrls.push(item.photoUrl);
  if (typeof item.voiceUrl === 'string' && item.voiceUrl) prevUrls.push(item.voiceUrl);
  const nextSet = new Set(details && Array.isArray(details.photos) ? details.photos.map(p => p.url) : []);
  if (details && typeof details.voiceUrl === 'string' && details.voiceUrl) nextSet.add(details.voiceUrl);
  if (operation === 'delete') {
    if (!item.canDeleteFootprint) throw new Error('只有创建者可以删除足迹');
    retiredPhotos = Array.from(new Set(prevUrls));
    local.timeline = entries.filter(entry => entry !== item);
    localWrite(local);
    return { ok: true, retiredPhotos, retiredCover: retiredPhotos[0] || '' };
  }
  if (operation === 'details') {
    const nextRevision = payload.revision + 1;
    retiredPhotos = Array.from(new Set(prevUrls)).filter(url => !nextSet.has(url));
    Object.assign(item, details, { footprintRevision: nextRevision });
    if (payload.includeNote === true) {
      item.footprintNotes = Object.assign({}, item.footprintNotes, { momo: myText });
      if (payload.fontId !== undefined) {
        item.footprintFonts = Object.assign({ momo: '', ta: '' }, item.footprintFonts, {
          momo: sanitizeFootprintFontId(payload.fontId),
        });
      }
    }
    localWrite(local);
    return { ok: true, footprintRevision: nextRevision, retiredPhotos, retiredCover: retiredPhotos[0] || '' };
  }
  throw new Error('无效操作');
}

function parseLocalPromisePinnedAt(val, fallback) {
  if (val === undefined) return fallback;
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
    throw new Error('置顶参数无效');
  }
  return Math.floor(val);
}

async function mutatePromise(operation, id, data) {
  const cloud = await ensureMode();
  if (cloud) {
    if (!useCloudFn()) throw new Error('约定需要 coupleSync 云函数');
    const input = { operation: operation, id: id, data: data };
    const result = operation === 'create' ? await createCloudRecord('mutatePromise', input) : await callCloud('mutatePromise', input);
    invalidateCloudRead('collection:promise');
    return result;
  }

  const local = localRead();
  const entries = Array.isArray(local.promise) ? local.promise.slice() : [];
  const payload = data && typeof data === 'object' ? data : {};
  const now = Date.now();

  if (operation === 'create') {
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    if (!title || title.length > 24) throw new Error('请输入 1 到 24 字的约定名称');
    if (payload.note !== undefined && typeof payload.note !== 'string') throw new Error('备注无效');
    const note = typeof payload.note === 'string' ? payload.note.trim().slice(0, 120) : '';
    const pinnedAt = parseLocalPromisePinnedAt(payload.pinnedAt, 0);
    if (payload.createdDate !== undefined && payload.createdDate !== '' && !time.parseDate(payload.createdDate)) {
      throw new Error('创建日期无效');
    }
    const createdDate = time.parseDate(payload.createdDate)
      ? String(payload.createdDate).trim()
      : time.formatDate(new Date());
    const item = {
      _id: newId(),
      coupleId: getCoupleId() || APP_ID,
      who: 'momo',
      title: title,
      note: note,
      pinnedAt: pinnedAt,
      createdDate: createdDate,
      myAgreed: true,
      taAgreed: false,
      myAgreedAt: now,
      taAgreedAt: 0,
      done: false,
      doneDate: '',
      donePhoto: '',
      doneNotes: { momo: '', ta: '' },
      _createdAt: now,
      _updatedAt: now,
    };
    entries.push(item);
    local.promise = entries;
    localWrite(local);
    return { ok: true, item: item };
  }

  const idx = entries.findIndex(function (entry) {
    return entry && entry._id === id;
  });
  if (idx < 0) throw new Error('约定不存在或已删除');
  const existing = entries[idx];

  if (operation === 'agree') {
    if (existing.myAgreed) return { ok: true, item: existing };
    const updated = Object.assign({}, existing, {
      myAgreed: true,
      myAgreedAt: now,
      _updatedAt: now,
    });
    entries[idx] = updated;
    local.promise = entries;
    localWrite(local);
    return { ok: true, item: updated };
  }

  if (operation === 'edit') {
    const title = typeof payload.title === 'string' ? payload.title.trim() : '';
    if (!title || title.length > 24) throw new Error('请输入 1 到 24 字的约定名称');
    if (payload.note !== undefined && typeof payload.note !== 'string') throw new Error('备注无效');
    const note = payload.note === undefined ? String(existing.note || '') : payload.note.trim().slice(0, 120);
    const pinnedAt = parseLocalPromisePinnedAt(payload.pinnedAt, Number(existing.pinnedAt) || 0);
    const updated = Object.assign({}, existing, {
      title: title,
      note: note,
      pinnedAt: pinnedAt,
      _updatedAt: now,
    });
    let retiredPhoto = '';
    if (existing.done === true) {
      if (payload.doneDate !== undefined) {
        if (payload.doneDate && !time.parseDate(payload.doneDate)) throw new Error('兑现日期无效');
        updated.doneDate = payload.doneDate ? String(payload.doneDate).trim() : (existing.doneDate || time.formatDate(new Date()));
      }
      if (payload.donePhoto !== undefined) {
        const nextPhoto = typeof payload.donePhoto === 'string' ? payload.donePhoto : '';
        if (existing.donePhoto && existing.donePhoto !== nextPhoto) retiredPhoto = existing.donePhoto;
        updated.donePhoto = nextPhoto;
      }
      if (payload.myNote !== undefined) {
        const myText = typeof payload.myNote === 'string' ? payload.myNote.trim().slice(0, 80) : '';
        updated.doneNotes = Object.assign({ momo: '', ta: '' }, existing.doneNotes, { momo: myText });
      }
    }
    entries[idx] = updated;
    local.promise = entries;
    localWrite(local);
    return { ok: true, item: updated, retiredPhoto: retiredPhoto };
  }

  if (operation === 'fulfill') {
    if (payload.doneDate !== undefined && payload.doneDate !== '' && !time.parseDate(payload.doneDate)) {
      throw new Error('兑现日期无效');
    }
    const doneDate = time.parseDate(payload.doneDate) ? String(payload.doneDate).trim() : time.formatDate(new Date());
    const nextPhoto = payload.donePhoto !== undefined
      ? (typeof payload.donePhoto === 'string' ? payload.donePhoto : '')
      : (existing.donePhoto || '');
    const retiredPhoto = existing.donePhoto && existing.donePhoto !== nextPhoto ? existing.donePhoto : '';
    const nextNotes = Object.assign({ momo: '', ta: '' }, existing.doneNotes);
    if (payload.myNote !== undefined) {
      nextNotes.momo = typeof payload.myNote === 'string' ? payload.myNote.trim().slice(0, 80) : '';
    }
    const updated = Object.assign({}, existing, {
      done: true,
      doneDate: doneDate,
      donePhoto: nextPhoto,
      doneNotes: nextNotes,
      _updatedAt: now,
    });
    entries[idx] = updated;
    local.promise = entries;
    localWrite(local);
    return { ok: true, item: updated, retiredPhoto: retiredPhoto };
  }

  if (operation === 'note') {
    if (existing.done !== true) throw new Error('约定尚未兑现');
    const myText = typeof payload.myNote === 'string' ? payload.myNote.trim().slice(0, 80) : '';
    const updated = Object.assign({}, existing, {
      doneNotes: Object.assign({ momo: '', ta: '' }, existing.doneNotes, { momo: myText }),
      _updatedAt: now,
    });
    entries[idx] = updated;
    local.promise = entries;
    localWrite(local);
    return { ok: true, item: updated };
  }

  if (operation === 'reopen') {
    const retiredPhoto = existing.donePhoto || '';
    const updated = Object.assign({}, existing, {
      done: false,
      doneDate: '',
      donePhoto: '',
      doneNotes: { momo: '', ta: '' },
      _updatedAt: now,
    });
    entries[idx] = updated;
    local.promise = entries;
    localWrite(local);
    return { ok: true, item: updated, retiredPhoto: retiredPhoto };
  }

  if (operation === 'delete') {
    const retiredPhoto = existing.donePhoto || '';
    local.promise = entries.filter(function (entry) {
      return entry && entry._id !== id;
    });
    localWrite(local);
    return { ok: true, retiredPhoto: retiredPhoto };
  }

  throw new Error('无效操作');
}

function validateLocalLedgerCategory(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const name = typeof src.name === 'string' ? src.name.trim() : '';
  if (!name || name.length > 16) {
    throw Object.assign(new Error('请输入 1 到 16 字的分类名称'), { code: 'INVALID_ARGS' });
  }
  return {
    name: name,
    icon: ledgerIcons.isValidLedgerIcon(src.icon) ? src.icon : ledgerIcons.DEFAULT_LEDGER_ICON,
    color: courseColors.isValidColor(src.color) ? src.color : '',
    private: Boolean(src.private),
  };
}

function parseLocalLedgerCents(v) {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 999999999) return 0;
  return n;
}

function resolveLocalLedgerCategory(docs, payload, coupleId, now) {
  if (payload.newCategory && typeof payload.newCategory === 'object') {
    const clean = validateLocalLedgerCategory(payload.newCategory);
    const catDoc = {
      _id: newId(),
      coupleId: coupleId,
      who: 'momo',
      kind: 'category',
      name: clean.name,
      icon: clean.icon,
      color: clean.color,
      private: clean.private,
      _createdAt: now,
      _updatedAt: now,
    };
    docs.push(catDoc);
    return {
      categoryId: catDoc._id,
      categoryName: catDoc.name,
      categoryIcon: catDoc.icon,
      categoryColor: catDoc.color,
      createdCategory: catDoc,
    };
  }
  const cid = typeof payload.categoryId === 'string' ? payload.categoryId.trim() : '';
  if (!cid) {
    return {
      categoryId: '',
      categoryName: '',
      categoryIcon: ledgerIcons.DEFAULT_LEDGER_ICON,
      categoryColor: '',
      createdCategory: null,
    };
  }
  const cat = docs.find(function (d) { return d && d._id === cid && d.kind === 'category'; });
  if (!cat) {
    throw Object.assign(new Error('分类不存在或无权使用'), { code: 'FORBIDDEN' });
  }
  if (cat.who === 'ta') {
    throw Object.assign(new Error('只能选择自己的分类'), { code: 'FORBIDDEN' });
  }
  return {
    categoryId: cat._id,
    categoryName: cat.name || '',
    categoryIcon: ledgerIcons.isValidLedgerIcon(cat.icon) ? cat.icon : ledgerIcons.DEFAULT_LEDGER_ICON,
    categoryColor: courseColors.isValidColor(cat.color) ? cat.color : '',
    createdCategory: null,
  };
}

async function mutateLedger(operation, id, data) {
  const cloud = await ensureMode();
  if (cloud) {
    if (!useCloudFn()) throw new Error('记账需要 coupleSync 云函数');
    const input = { operation: operation, id: id, data: data };
    const isCreate = operation === 'createCategory' || operation === 'createEntry';
    const result = isCreate
      ? await createCloudRecord('mutateLedger', input)
      : await callCloud('mutateLedger', input);
    invalidateCloudRead('collection:ledger');
    return result;
  }

  const local = localRead();
  const docs = Array.isArray(local.ledger) ? local.ledger.slice() : [];
  const payload = data && typeof data === 'object' ? data : {};
  const coupleId = getCoupleId() || APP_ID;
  const now = Date.now();

  if (operation === 'createCategory') {
    const clean = validateLocalLedgerCategory(payload);
    const item = {
      _id: newId(),
      coupleId: coupleId,
      who: 'momo',
      kind: 'category',
      name: clean.name,
      icon: clean.icon,
      color: clean.color,
      private: clean.private,
      _createdAt: now,
      _updatedAt: now,
    };
    docs.push(item);
    local.ledger = docs;
    localWrite(local);
    return { ok: true, item: item };
  }

  if (operation === 'createEntry') {
    const amountCents = parseLocalLedgerCents(payload.amountCents);
    if (!amountCents) throw Object.assign(new Error('请输入有效金额'), { code: 'INVALID_ARGS' });
    if (payload.title !== undefined && typeof payload.title !== 'string') {
      throw Object.assign(new Error('名称无效'), { code: 'INVALID_ARGS' });
    }
    if (payload.note !== undefined && typeof payload.note !== 'string') {
      throw Object.assign(new Error('备注无效'), { code: 'INVALID_ARGS' });
    }
    if (payload.date !== undefined && payload.date !== '' && !time.parseDate(payload.date)) {
      throw Object.assign(new Error('日期无效'), { code: 'INVALID_ARGS' });
    }
    const date = time.parseDate(payload.date) ? String(payload.date).trim() : time.formatDate(new Date());
    const catResolved = resolveLocalLedgerCategory(docs, payload, coupleId, now);
    const item = {
      _id: newId(),
      coupleId: coupleId,
      who: 'momo',
      kind: 'entry',
      type: payload.type === 'income' ? 'income' : 'expense',
      amountCents: amountCents,
      title: typeof payload.title === 'string' ? payload.title.trim().slice(0, 30) : '',
      note: typeof payload.note === 'string' ? payload.note.trim().slice(0, 120) : '',
      date: date,
      monthKey: date.slice(0, 7),
      categoryId: catResolved.categoryId,
      categoryName: catResolved.categoryName,
      categoryIcon: catResolved.categoryIcon,
      categoryColor: catResolved.categoryColor,
      private: Boolean(payload.private),
      _createdAt: now,
      _updatedAt: now,
    };
    docs.push(item);
    local.ledger = docs;
    localWrite(local);
    return { ok: true, item: item, createdCategory: catResolved.createdCategory };
  }

  const idx = docs.findIndex(function (d) { return d && d._id === id; });
  if (idx < 0) throw Object.assign(new Error('记录不存在或无权操作'), { code: 'FORBIDDEN' });
  const existing = docs[idx];

  if (operation === 'updateCategory' || operation === 'deleteCategory') {
    if (existing.kind !== 'category') {
      throw Object.assign(new Error('分类不存在或无权操作'), { code: 'FORBIDDEN' });
    }
    if (existing.who === 'ta') {
      throw Object.assign(new Error(operation === 'updateCategory' ? '只能修改自己的分类' : '只能删除自己的分类'), { code: 'FORBIDDEN' });
    }
    if (operation === 'updateCategory') {
      const clean = validateLocalLedgerCategory(payload);
      const updated = Object.assign({}, existing, {
        name: clean.name,
        icon: clean.icon,
        color: clean.color,
        private: clean.private,
        _updatedAt: now,
      });
      docs[idx] = updated;
      local.ledger = docs;
      localWrite(local);
      return { ok: true, item: updated };
    }

    let detachedCount = 0;
    const remaining = [];
    docs.forEach(function (d) {
      if (!d || d._id === id) return;
      if (d.kind === 'entry' && d.categoryId === id && d.who !== 'ta') {
        detachedCount += 1;
        remaining.push(Object.assign({}, d, {
          categoryId: '',
          categoryName: existing.name || '',
          categoryIcon: ledgerIcons.isValidLedgerIcon(existing.icon) ? existing.icon : ledgerIcons.DEFAULT_LEDGER_ICON,
          categoryColor: courseColors.isValidColor(existing.color) ? existing.color : '',
          private: d.private === true || existing.private === true,
          _updatedAt: now,
        }));
      } else {
        remaining.push(d);
      }
    });
    local.ledger = remaining;
    localWrite(local);
    return { ok: true, detachedCount: detachedCount };
  }

  if (existing.kind !== 'entry') {
    throw Object.assign(new Error('账目不存在或无权操作'), { code: 'FORBIDDEN' });
  }
  if (existing.who === 'ta') {
    throw Object.assign(new Error(operation === 'updateEntry' ? '只能修改自己的账目' : '只能删除自己的账目'), { code: 'FORBIDDEN' });
  }

  if (operation === 'deleteEntry') {
    local.ledger = docs.filter(function (d) { return d && d._id !== id; });
    localWrite(local);
    return { ok: true };
  }

  if (operation === 'updateEntry') {
    const amountCents = payload.amountCents !== undefined
      ? parseLocalLedgerCents(payload.amountCents)
      : parseLocalLedgerCents(existing.amountCents);
    if (!amountCents) throw Object.assign(new Error('请输入有效金额'), { code: 'INVALID_ARGS' });
    if (payload.title !== undefined && typeof payload.title !== 'string') {
      throw Object.assign(new Error('名称无效'), { code: 'INVALID_ARGS' });
    }
    if (payload.note !== undefined && typeof payload.note !== 'string') {
      throw Object.assign(new Error('备注无效'), { code: 'INVALID_ARGS' });
    }
    if (payload.date !== undefined && payload.date !== '' && !time.parseDate(payload.date)) {
      throw Object.assign(new Error('日期无效'), { code: 'INVALID_ARGS' });
    }
    const nextDate = payload.date !== undefined
      ? (time.parseDate(payload.date) ? String(payload.date).trim() : (existing.date || time.formatDate(new Date())))
      : (existing.date || time.formatDate(new Date()));
    const catResolved = (payload.newCategory !== undefined || payload.categoryId !== undefined)
      ? resolveLocalLedgerCategory(docs, payload, coupleId, now)
      : {
          categoryId: existing.categoryId || '',
          categoryName: existing.categoryName || '',
          categoryIcon: ledgerIcons.isValidLedgerIcon(existing.categoryIcon) ? existing.categoryIcon : ledgerIcons.DEFAULT_LEDGER_ICON,
          categoryColor: courseColors.isValidColor(existing.categoryColor) ? existing.categoryColor : '',
          createdCategory: null,
        };
    const updated = Object.assign({}, existing, {
      type: payload.type !== undefined ? (payload.type === 'income' ? 'income' : 'expense') : (existing.type === 'income' ? 'income' : 'expense'),
      amountCents: amountCents,
      title: payload.title !== undefined ? payload.title.trim().slice(0, 30) : String(existing.title || ''),
      note: payload.note !== undefined ? payload.note.trim().slice(0, 120) : String(existing.note || ''),
      date: nextDate,
      monthKey: nextDate.slice(0, 7),
      categoryId: catResolved.categoryId,
      categoryName: catResolved.categoryName,
      categoryIcon: catResolved.categoryIcon,
      categoryColor: catResolved.categoryColor,
      private: payload.private !== undefined ? Boolean(payload.private) : Boolean(existing.private),
      _updatedAt: now,
    });
    docs[idx] = updated;
    local.ledger = docs;
    localWrite(local);
    return { ok: true, item: updated, createdCategory: catResolved.createdCategory };
  }

  throw new Error('无效操作');
}

function courseSlotsOverlap(a, b) {
  const aStart = Number(a && a.start) || 1;
  const aEnd = Number((a && a.end) || aStart) || aStart;
  const bStart = Number(b && b.start) || 1;
  const bEnd = Number((b && b.end) || bStart) || bStart;
  return (
    Number(a && a.day) === Number(b && b.day) &&
    aStart <= bEnd &&
    aEnd >= bStart &&
    courseWeeks.weeksOverlap(a && a.weeks, b && b.weeks)
  );
}

function validateImportBatch(courses, existingMine, mode) {
  for (let i = 0; i < courses.length; i += 1) {
    for (let j = i + 1; j < courses.length; j += 1) {
      if (courseSlotsOverlap(courses[i], courses[j])) {
        throw Object.assign(new Error('导入课程存在节次重叠'), { code: 'COURSE_CONFLICT' });
      }
    }
  }
  if (mode === 'append') {
    for (let i = 0; i < courses.length; i += 1) {
      for (let j = 0; j < existingMine.length; j += 1) {
        if (courseSlotsOverlap(courses[i], existingMine[j])) {
          throw Object.assign(new Error('与现有课程节次重叠'), { code: 'COURSE_CONFLICT' });
        }
      }
    }
  }
}

async function parseScheduleImage(filePath, maxPeriods) {
  if (!filePath || typeof filePath !== 'string') {
    throw new Error('请选择课表截图');
  }
  const cloud = await ensureMode();
  if (!cloud || !useCloudFn()) {
    throw new Error(_cloudError || '截图识别需要云开发已部署 coupleSync');
  }
  const coupleId = getCoupleId();
  if (!coupleId) {
    throw new Error('请先完成空间配对');
  }

  const extMatch = /\.(png|jpe?g|webp|gif)(?:$|\?)/i.exec(filePath);
  const ext = extMatch ? '.' + extMatch[1].toLowerCase().replace('jpeg', 'jpg') : '.jpg';
  const cloudPath =
    'couples/' + coupleId + '/schedule-import/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + ext;

  const uploaded = await wx.cloud.uploadFile({ filePath: filePath, cloudPath: cloudPath });
  if (!uploaded || !uploaded.fileID) {
    throw new Error('截图上传失败');
  }

  try {
    return await callCloud('parseSchedule', {
      fileID: uploaded.fileID,
      maxPeriods: Number(maxPeriods) || 0,
    });
  } catch (error) {
    // handleParseSchedule 内部会在 finally 清理合法 fileID；仅当请求未进入云函数、传输失败或旧版云函数不支持时由客户端兜底清理
    if (!error || !error.code || error.code === 'UNKNOWN_ACTION' || error.code === 'CLOUD_TRANSPORT') {
      await deleteCloudFiles([uploaded.fileID]).catch(function (cleanErr) {
        if (cleanErr && cleanErr.code === 'UNKNOWN_ACTION' && wx.cloud && typeof wx.cloud.deleteFile === 'function') {
          return wx.cloud.deleteFile({ fileList: [uploaded.fileID] }).catch(function () {});
        }
      });
    }
    if (error && error.code === 'UNKNOWN_ACTION') {
      throw Object.assign(new Error('请先重新上传并部署云函数 coupleSync'), { code: 'UNKNOWN_ACTION' });
    }
    throw error;
  }
}

async function importCourses(courses, mode) {
  const importMode = mode === 'append' ? 'append' : 'replace';
  const cleanList = (Array.isArray(courses) ? courses : []).map(function (c) {
    return {
      who: 'momo',
      name: String((c && c.name) || '').trim().slice(0, 20),
      room: String((c && c.room) || '').trim().slice(0, 20),
      day: Number(c && c.day),
      start: Number(c && c.start),
      end: Number((c && c.end) || (c && c.start)),
      weeks: courseWeeks.normalizeWeeks(c && c.weeks),
      color: typeof (c && c.color) === 'string' ? c.color : '',
    };
  });
  if (cleanList.length === 0) {
    throw new Error('没有可导入的课程');
  }

  const cloud = await ensureMode();

  if (!cloud) {
    const local = localRead();
    const existing = Array.isArray(local.course) ? local.course : [];
    const existingMine = existing.filter(function (c) {
      return c && (!c.who || c.who === 'momo');
    });
    validateImportBatch(cleanList, existingMine, importMode);

    const keepList = importMode === 'replace'
      ? existing.filter(function (c) { return c && c.who === 'ta'; })
      : existing.slice();
    const now = Date.now();
    const added = cleanList.map(function (c, idx) {
      return Object.assign({}, c, {
        _id: newId(),
        coupleId: getCoupleId() || APP_ID,
        _createdAt: now + idx,
      });
    });
    local.course = keepList.concat(added);
    localWrite(local);
    return {
      ok: true,
      importedCount: added.length,
      removedCount: importMode === 'replace' ? existing.length - keepList.length : 0,
      items: added,
    };
  }

  if (useCloudFn()) {
    try {
      const res = await callCloud('importCourses', { mode: importMode, courses: cleanList });
      invalidateCloudRead('collection:course');
      return res;
    } catch (error) {
      if (!error || error.code !== 'UNKNOWN_ACTION') throw error;

      const existing = await fetchAll('course');
      const existingMine = existing.filter(function (c) {
        return c && (!c.who || c.who === 'momo');
      });
      validateImportBatch(cleanList, existingMine, importMode);

      const added = [];
      try {
        for (let i = 0; i < cleanList.length; i += 1) {
          added.push(await addItem('course', cleanList[i]));
        }
      } catch (insertErr) {
        for (let i = 0; i < added.length; i += 1) {
          if (added[i] && added[i]._id) {
            await removeItem('course', added[i]._id).catch(function () {});
          }
        }
        throw insertErr;
      }

      let removedCount = 0;
      if (importMode === 'replace') {
        for (let i = 0; i < existingMine.length; i += 1) {
          if (existingMine[i] && existingMine[i]._id) {
            await removeItem('course', existingMine[i]._id);
            removedCount += 1;
          }
        }
      }
      return {
        ok: true,
        importedCount: added.length,
        removedCount: removedCount,
        items: added,
      };
    }
  }

  const existing = await fetchAll('course');
  const existingMine = existing.filter(function (c) {
    return c && (!c.who || c.who === 'momo');
  });
  validateImportBatch(cleanList, existingMine, importMode);

  const now = Date.now();
  const col = db().collection('course');
  const added = [];
  try {
    for (let i = 0; i < cleanList.length; i += 1) {
      const payload = Object.assign({}, cleanList[i], {
        coupleId: getCoupleId() || APP_ID,
        _createdAt: now + i,
      });
      const res = await col.add({ data: payload });
      added.push(Object.assign({ _id: res._id }, payload));
    }
  } catch (insertErr) {
    for (let i = 0; i < added.length; i += 1) {
      await col.doc(added[i]._id).remove().catch(function () {});
    }
    throw insertErr;
  }

  let removedCount = 0;
  if (importMode === 'replace') {
    for (let i = 0; i < existingMine.length; i += 1) {
      if (existingMine[i] && existingMine[i]._id) {
        await col.doc(existingMine[i]._id).remove();
        removedCount += 1;
      }
    }
  }
  return {
    ok: true,
    importedCount: added.length,
    removedCount: removedCount,
    items: added,
  };
}

module.exports = {
  APP_ID: APP_ID,
  DEFAULT_CLOUD_ENV: DEFAULT_CLOUD_ENV,
  DEFAULT_PROFILE: DEFAULT_PROFILE,
  initCloud: initCloud,
  ensureMode: ensureMode,
  ensureSession: ensureSession,
  isCloudReady: isCloudReady,
  getSession: getSession,
  getCoupleId: getCoupleId,
  getInviteCode: getInviteCode,
  isPaired: isPaired,
  getCloudError: getCloudError,
  markSpaceEntered: markSpaceEntered,
  hasSpaceEntered: hasSpaceEntered,
  clearSpaceEntered: clearSpaceEntered,
  getMessageReadState: getMessageReadState,
  markMessageRead: markMessageRead,
  getMessageSeenAt: getMessageSeenAt,
  setMessageSeenAt: setMessageSeenAt,
  setLocalBypass: setLocalBypass,
  shouldShowPairGate: shouldShowPairGate,
  createSpace: createSpace,
  joinSpace: joinSpace,
  regenerateCode: regenerateCode,
  leaveSpace: leaveSpace,
  getAlbumPhotoUrls: getAlbumPhotoUrls,
  getMediaUrls: getMediaUrls,
  invalidateMediaUrl: invalidateMediaUrl,
  deleteCloudFiles: deleteCloudFiles,
  newId: newId,
  normalizeProfile: normalizeProfile,
  loadProfile: loadProfile,
  saveProfile: saveProfile,
  saveMyStatus: saveMyStatus,
  fetchAll: fetchAll,
  loadTimelineRecord: loadTimelineRecord,
  mutateFootprint,
  mutatePromise: mutatePromise,
  mutateLedger: mutateLedger,
  addItem: addItem,
  updateItem: updateItem,
  removeItem: removeItem,
  parseScheduleImage: parseScheduleImage,
  importCourses: importCourses,
};
