const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

const COUPLE_COL = 'couple';
const DATA_COLS = new Set(['milestone', 'timeline', 'photo', 'album', 'course', 'message']);
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const HISTORY_MAX = 60;
const VALID_THEMES = {
  oat: true,
  caramel: true,
  matcha: true,
  rose: true,
  mist: true,
  blue: true,
  pink: true,
  mint: true,
  lavender: true,
  peach: true,
  teal: true,
  amber: true,
  berry: true,
};
const VALID_SKINS = ['village', 'press', 'comic', 'fridge', 'stickers'];
const RETIRED_SKINS = ['journal', 'notebook', 'airmail'];

function errRes(code, message) {
  return { ok: false, code: code, message: message };
}

function todayStr() {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

function validDateStr(s) {
  const str = String(s || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return '';
  const date = new Date(str + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === str ? str : '';
}

function randomCode(len) {
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

async function generateUniqueCode() {
  for (let i = 0; i < 8; i += 1) {
    const code = randomCode(6);
    const hit = await db.collection(COUPLE_COL).where({ inviteCode: code }).limit(1).get();
    if (!hit.data || hit.data.length === 0) return code;
  }
  throw new Error('生成匹配码失败，请重试');
}

async function findSpaceByOpenid(openid) {
  const res = await db
    .collection(COUPLE_COL)
    .where(_.or([{ slotAOpenid: openid }, { slotBOpenid: openid }]))
    .limit(1)
    .get();
  const doc = res.data && res.data[0];
  if (!doc) return null;
  const role = doc.slotAOpenid === openid ? 'A' : 'B';
  return { doc: doc, role: role };
}

function translateWho(who, role) {
  const val = who === 'ta' ? 'ta' : 'momo';
  if (role === 'A') return val;
  return val === 'ta' ? 'momo' : 'ta';
}

function toStorageWho(who, role) {
  return translateWho(who, role);
}

function translateProfile(doc, role) {
  const isA = role === 'A';
  const myPrefix = isA ? 'momo' : 'ta';
  const taPrefix = isA ? 'ta' : 'momo';
  const myCap = isA ? 'Momo' : 'Ta';
  const taCap = isA ? 'Ta' : 'Momo';

  const rawHistory = Array.isArray(doc.statusHistory) ? doc.statusHistory : [];
  const statusHistory = rawHistory.map(function (entry) {
    return Object.assign({}, entry, {
      who: translateWho(entry.who, role),
    });
  });

  const out = {
    _id: doc._id,
    inviteCode: doc.inviteCode || '',
    partnerJoined: Boolean(doc.slotAOpenid && doc.slotBOpenid),
    myRole: role,
    startDate: doc.startDate || todayStr(),
    momoName: doc[myPrefix + 'Name'] || '我',
    taName: doc[taPrefix + 'Name'] || 'Ta',
    momoAvatar: doc[myPrefix + 'Avatar'] || '',
    taAvatar: doc[taPrefix + 'Avatar'] || '',
    momoBio: doc[myPrefix + 'Bio'] || '',
    taBio: doc[taPrefix + 'Bio'] || '',
    momoGender: doc[myPrefix + 'Gender'] || '',
    taGender: doc[taPrefix + 'Gender'] || '',
    momoTheme: doc[myPrefix + 'Theme'] || '',
    taTheme: doc[taPrefix + 'Theme'] || '',
    momoSkin: doc[myPrefix + 'Skin'] || '',
    skinVersion: 2,
    statusMomo: doc['status' + myCap] || { kind: 'idle', text: '', at: 0 },
    statusTa: doc['status' + taCap] || { kind: 'idle', text: '', at: 0 },
    statusAutoMomo: doc['statusAuto' + myCap] || null,
    statusAutoTa: doc['statusAuto' + taCap] || null,
    scheduleMomo: doc['schedule' + myCap] || null,
    scheduleTa: doc['schedule' + taCap] || null,
    statusHistory: statusHistory,
    _createdAt: doc._createdAt || 0,
    _updatedAt: doc._updatedAt || 0,
  };
  return out;
}

function buildSession(found) {
  if (!found || !found.doc) {
    return {
      ok: true,
      paired: false,
      partnerJoined: false,
      coupleId: '',
      inviteCode: '',
      role: '',
      profile: null,
    };
  }
  const doc = found.doc;
  return {
    ok: true,
    paired: true,
    partnerJoined: Boolean(doc.slotAOpenid && doc.slotBOpenid),
    coupleId: doc._id,
    inviteCode: doc.inviteCode || '',
    role: found.role,
    profile: translateProfile(doc, found.role),
  };
}

function translateItem(item, role) {
  const out = Object.assign({}, item);
  if (out.who === 'momo' || out.who === 'ta') {
    out.who = translateWho(out.who, role);
  }
  if (out.from === 'momo' || out.from === 'ta') {
    out.from = translateWho(out.from, role);
  }
  return out;
}

function toStorageData(data, role) {
  const out = Object.assign({}, data || {});
  delete out._id;
  delete out._openid;
  delete out.coupleId;
  delete out._creatorOpenid;
  if (out.who === 'momo' || out.who === 'ta') {
    out.who = toStorageWho(out.who, role);
  }
  if (out.from === 'momo' || out.from === 'ta') {
    out.from = toStorageWho(out.from, role);
  }
  return out;
}

function ownsRecord(collection, item, openid, role) {
  const myStorageWho = role === 'A' ? 'momo' : 'ta';
  if (collection === 'message') {
    if (item._creatorOpenid) return item._creatorOpenid === openid;
    const sender = item.from === 'ta' || item.who === 'ta' ? 'ta' : 'momo';
    return sender === myStorageWho;
  }
  if (collection === 'timeline' || collection === 'course') {
    return !item.who || item.who === myStorageWho;
  }
  return true;
}

function mergeStatusHistory(existingList, incomingList, role) {
  const map = {};
  const addEntry = function (entry, needTranslate) {
    if (!entry || !entry.at) return;
    const who = needTranslate ? toStorageWho(entry.who, role) : entry.who === 'ta' ? 'ta' : 'momo';
    const normalized = Object.assign({}, entry, { who: who });
    const key = who + ':' + Number(entry.at);
    map[key] = normalized;
  };

  (Array.isArray(existingList) ? existingList : []).forEach(function (e) {
    addEntry(e, false);
  });
  (Array.isArray(incomingList) ? incomingList : []).forEach(function (e) {
    addEntry(e, true);
  });

  return Object.keys(map)
    .map(function (k) {
      return map[k];
    })
    .sort(function (a, b) {
      return (Number(a.at) || 0) - (Number(b.at) || 0);
    })
    .slice(-HISTORY_MAX);
}

async function handleCreateSpace(openid, event) {
  const existing = await findSpaceByOpenid(openid);
  if (existing) {
    return Object.assign(buildSession(existing), { alreadyExists: true });
  }

  const inviteCode = await generateUniqueCode();
  const now = Date.now();
  const doc = {
    inviteCode: inviteCode,
    slotAOpenid: openid,
    slotBOpenid: '',
    startDate: validDateStr(event && event.startDate) || todayStr(),
    momoName: '',
    taName: '',
    momoAvatar: '',
    taAvatar: '',
    momoBio: '',
    taBio: '',
    momoGender: '',
    taGender: '',
    momoTheme: '',
    taTheme: '',
    statusMomo: { kind: 'idle', text: '', at: 0 },
    statusTa: { kind: 'idle', text: '', at: 0 },
    statusHistory: [],
    _createdAt: now,
    _updatedAt: now,
  };
  const added = await db.collection(COUPLE_COL).add({ data: doc });
  return buildSession({ doc: Object.assign({ _id: added._id }, doc), role: 'A' });
}

async function handleJoinSpace(openid, event) {
  const code = String((event && event.inviteCode) || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) {
    return errRes('INVALID_CODE', '请输入正确的匹配码');
  }

  const targetRes = await db.collection(COUPLE_COL).where({ inviteCode: code }).limit(1).get();
  const target = targetRes.data && targetRes.data[0];
  if (!target) {
    return errRes('INVALID_CODE', '匹配码不存在，请核对后再试');
  }

  if (target.slotAOpenid === openid || target.slotBOpenid === openid) {
    const role = target.slotAOpenid === openid ? 'A' : 'B';
    return buildSession({ doc: target, role: role });
  }

  if (target.slotAOpenid && target.slotBOpenid) {
    return errRes('SPACE_FULL', '该空间已配对满两人');
  }

  const existing = await findSpaceByOpenid(openid);
  if (existing) {
    const hasBoth = Boolean(existing.doc.slotAOpenid && existing.doc.slotBOpenid);
    if (hasBoth) {
      return errRes('ALREADY_PAIRED', '当前账号已配对，请先在「我的」解除配对');
    }
  }

  const slotField = !target.slotBOpenid ? 'slotBOpenid' : 'slotAOpenid';
  const upd = await db
    .collection(COUPLE_COL)
    .where({ _id: target._id, [slotField]: '' })
    .update({
      data: {
        [slotField]: openid,
        _updatedAt: Date.now(),
      },
    });

  if (!upd || !upd.stats || upd.stats.updated !== 1) {
    return errRes('SPACE_FULL', '该空间已配对满两人');
  }

  // 若此前仅在空单人空间里等待，加入成功后清理旧的单人占位记录
  if (existing && existing.doc._id !== target._id) {
    const oldDoc = existing.doc;
    const otherSlot = existing.role === 'A' ? oldDoc.slotBOpenid : oldDoc.slotAOpenid;
    if (!otherSlot) {
      await db.collection(COUPLE_COL).doc(oldDoc._id).remove().catch(function () {});
    }
  }

  const latest = await db.collection(COUPLE_COL).doc(target._id).get();
  const doc = latest.data;
  const role = doc.slotAOpenid === openid ? 'A' : 'B';
  return buildSession({ doc: doc, role: role });
}

async function handleRegenerateCode(openid) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未加入任何空间');
  if (found.doc.slotAOpenid && found.doc.slotBOpenid) {
    return errRes('ALREADY_PAIRED', '已配对满两人，无需更换匹配码');
  }
  const inviteCode = await generateUniqueCode();
  await db.collection(COUPLE_COL).doc(found.doc._id).update({
    data: { inviteCode: inviteCode, _updatedAt: Date.now() },
  });
  return { ok: true, inviteCode: inviteCode };
}

async function handleLeaveSpace(openid) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return { ok: true };
  const doc = found.doc;
  const slotField = found.role === 'A' ? 'slotAOpenid' : 'slotBOpenid';
  const otherOpenid = found.role === 'A' ? doc.slotBOpenid : doc.slotAOpenid;

  if (!otherOpenid) {
    await db.collection(COUPLE_COL).doc(doc._id).remove();
    return { ok: true };
  }

  await db.collection(COUPLE_COL).doc(doc._id).update({
    data: {
      [slotField]: '',
      _updatedAt: Date.now(),
    },
  });
  return { ok: true };
}

async function handleSaveProfile(openid, event) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const doc = found.doc;
  const role = found.role;
  const incoming = (event && event.profile) || {};
  const isA = role === 'A';
  const myPrefix = isA ? 'momo' : 'ta';
  const myCap = isA ? 'Momo' : 'Ta';
  const patch = { _updatedAt: Date.now() };

  if (incoming.momoName !== undefined) {
    const cleanName = String(incoming.momoName || '').trim().slice(0, 12);
    if (cleanName && !(cleanName === '我' && !doc[myPrefix + 'Name'])) {
      patch[myPrefix + 'Name'] = cleanName;
    }
  }
  if (incoming.momoAvatar !== undefined) {
    patch[myPrefix + 'Avatar'] = String(incoming.momoAvatar || '');
  }
  if (incoming.momoBio !== undefined) {
    patch[myPrefix + 'Bio'] = String(incoming.momoBio || '').trim().slice(0, 32);
  }
  if (incoming.momoGender !== undefined) {
    const g = String(incoming.momoGender || '');
    if (g === 'male' || g === 'female' || g === '') {
      patch[myPrefix + 'Gender'] = g;
    }
  }
  if (incoming.momoTheme !== undefined) {
    const t = String(incoming.momoTheme || '').trim();
    if (!t || VALID_THEMES[t]) {
      patch[myPrefix + 'Theme'] = t;
    }
  }
  if (VALID_SKINS.indexOf(incoming.momoSkin) >= 0) {
    patch[myPrefix + 'Skin'] = incoming.momoSkin;
  } else if (RETIRED_SKINS.indexOf(incoming.momoSkin) >= 0) {
    patch[myPrefix + 'Skin'] = 'stickers';
  }
  if (incoming.statusMomo !== undefined) {
    patch['status' + myCap] = incoming.statusMomo;
  }
  if (incoming.statusAutoMomo !== undefined) {
    patch['statusAuto' + myCap] = incoming.statusAutoMomo;
  }
  if (incoming.scheduleMomo !== undefined) {
    patch['schedule' + myCap] = incoming.scheduleMomo;
  }
  if (incoming.startDate !== undefined) {
    const d = validDateStr(incoming.startDate);
    if (d) patch.startDate = d;
  }
  if (Array.isArray(incoming.statusHistory)) {
    patch.statusHistory = mergeStatusHistory(doc.statusHistory, incoming.statusHistory, role);
  }

  await db.collection(COUPLE_COL).doc(doc._id).update({ data: patch });
  const latest = await db.collection(COUPLE_COL).doc(doc._id).get();
  return {
    ok: true,
    profile: translateProfile(latest.data, role),
  };
}

function canReadTimeline(item, role, now) {
  if (translateWho(item.who, role) === 'momo') return true;
  if (item.visibility === 'self') return false;
  const visibleAt = Number(item.visibleAt) || 0;
  return visibleAt <= 0 || now >= visibleAt;
}

async function handleLoadTimelineRecord(openid, event) {
  const id = event.id;
  if (typeof id !== 'string' || !id) return errRes('INVALID_ARGS', '参数无效');

  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const res = await db.collection('timeline').where({ _id: id, coupleId: found.doc._id }).limit(1).get();
  const item = res.data && res.data[0];
  return {
    ok: true,
    item: item && canReadTimeline(item, found.role, Date.now()) ? translateItem(item, found.role) : null,
  };
}

async function handleFetchAll(openid, event) {
  const colName = String((event && event.collection) || '');
  if (!DATA_COLS.has(colName)) return errRes('INVALID_COLLECTION', '无效集合');

  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const coupleId = found.doc._id;
  const role = found.role;
  const PAGE = 100;
  let out = [];
  let skip = 0;

  for (;;) {
    const res = await db
      .collection(colName)
      .where({ coupleId: coupleId })
      .orderBy('_createdAt', 'desc')
      .skip(skip)
      .limit(PAGE)
      .get();
    const chunk = res.data || [];
    out = out.concat(chunk);
    if (chunk.length < PAGE || skip >= 1000) break;
    skip += PAGE;
  }

  const nowMs = Date.now();
  const filtered =
    colName === 'timeline'
      ? out.filter(function (item) {
          return canReadTimeline(item, role, nowMs);
        })
      : out;

  return {
    ok: true,
    list: filtered.map(function (item) {
      return translateItem(item, role);
    }),
  };
}

async function handleAddItem(openid, event) {
  const colName = String((event && event.collection) || '');
  if (!DATA_COLS.has(colName)) return errRes('INVALID_COLLECTION', '无效集合');

  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const payload = Object.assign(toStorageData(event && event.data, found.role), {
    coupleId: found.doc._id,
    _creatorOpenid: openid,
    _createdAt: Date.now(),
  });
  if (colName === 'message') {
    payload.from = toStorageWho('momo', found.role);
    payload.who = payload.from;
  }
  const res = await db.collection(colName).add({ data: payload });
  return {
    ok: true,
    item: translateItem(Object.assign({ _id: res._id }, payload), found.role),
  };
}

async function handleUpdateItem(openid, event) {
  const colName = String((event && event.collection) || '');
  const id = String((event && event.id) || '');
  if (!DATA_COLS.has(colName) || !id) return errRes('INVALID_ARGS', '参数无效');

  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const existingRes = await db.collection(colName).doc(id).get();
  const existing = existingRes && existingRes.data;
  if (!existing || existing.coupleId !== found.doc._id) {
    return errRes('FORBIDDEN', '无权修改该记录');
  }

  if (!ownsRecord(colName, existing, openid, found.role)) {
    return errRes('FORBIDDEN', '只能修改自己的记录');
  }

  const payload = Object.assign(toStorageData(event && event.data, found.role), {
    _updatedAt: Date.now(),
  });
  if (colName === 'message') {
    delete payload.from;
    delete payload.who;
  }
  await db.collection(colName).doc(id).update({ data: payload });
  return { ok: true };
}

async function handleRemoveItem(openid, event) {
  const colName = String((event && event.collection) || '');
  const id = String((event && event.id) || '');
  if (!DATA_COLS.has(colName) || !id) return errRes('INVALID_ARGS', '参数无效');

  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const existingRes = await db.collection(colName).doc(id).get();
  const existing = existingRes && existingRes.data;
  if (!existing || existing.coupleId !== found.doc._id) {
    return errRes('FORBIDDEN', '无权删除该记录');
  }

  if (!ownsRecord(colName, existing, openid, found.role)) {
    return errRes('FORBIDDEN', '只能删除自己的记录');
  }

  await db.collection(colName).doc(id).remove();
  return { ok: true };
}

async function handleDeleteFiles(openid, event) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const rawList = Array.isArray(event && event.fileList) ? event.fileList : [];
  const prefix = 'couples/' + found.doc._id + '/';
  const allowed = rawList.filter(function (id) {
    return typeof id === 'string' && id.indexOf('cloud://') === 0 && id.indexOf(prefix) >= 0;
  });

  if (allowed.length === 0) return { ok: true, deleted: 0 };
  const res = await cloud.deleteFile({ fileList: allowed });
  return { ok: true, fileList: res.fileList || [] };
}

async function handleGetAlbumPhotoUrls(openid, event) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const prefix = 'couples/' + found.doc._id + '/couple-photos/';
  const requested = Array.isArray(event.fileList) ? event.fileList.slice(0, 50) : [];
  const allowed = requested.filter(function (id) {
    const match = typeof id === 'string' && /^cloud:\/\/[\w.-]+\/(.*)$/.exec(id);
    if (!match || match[1].indexOf(prefix) !== 0) return false;
    return /^\d{4}-\d{2}-\d{2}\/[a-z0-9]+\.[a-z0-9]+$/i.test(match[1].slice(prefix.length));
  });
  if (allowed.length === 0) return { ok: true, fileList: [] };

  const res = await cloud.getTempFileURL({ fileList: allowed });
  return { ok: true, fileList: res.fileList || [] };
}

async function handleGetFontUrls(event) {
  const rawList = Array.isArray(event && event.fileList) ? event.fileList : [];
  const allowed = rawList.filter(function (id) {
    return typeof id === 'string' && /^cloud:\/\/[^/]+\/fonts\/[\w.-]+\.(?:woff2|ttf|otf)$/i.test(id);
  }).slice(0, 16);
  if (allowed.length === 0) return { ok: true, fileList: [] };
  const res = await cloud.getTempFileURL({ fileList: allowed });
  return { ok: true, fileList: (res && res.fileList) || [] };
}

exports.main = async function (event) {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) return errRes('NO_OPENID', '无法获取用户身份');

  const action = String((event && event.action) || 'getSession');
  try {
    switch (action) {
      case 'getSession':
      case 'loadProfile': {
        const found = await findSpaceByOpenid(openid);
        if (action === 'loadProfile' && !found) {
          return errRes('NOT_PAIRED', '尚未配对');
        }
        return buildSession(found);
      }
      case 'createSpace':
        return await handleCreateSpace(openid, event);
      case 'joinSpace':
        return await handleJoinSpace(openid, event);
      case 'regenerateCode':
        return await handleRegenerateCode(openid);
      case 'leaveSpace':
        return await handleLeaveSpace(openid);
      case 'saveProfile':
        return await handleSaveProfile(openid, event);
      case 'fetchAll':
        return await handleFetchAll(openid, event);
      case 'loadTimelineRecord':
        return await handleLoadTimelineRecord(openid, event);
      case 'addItem':
        return await handleAddItem(openid, event);
      case 'updateItem':
        return await handleUpdateItem(openid, event);
      case 'removeItem':
        return await handleRemoveItem(openid, event);
      case 'deleteFiles':
        return await handleDeleteFiles(openid, event);
      case 'getAlbumPhotoUrls':
        return await handleGetAlbumPhotoUrls(openid, event);
      case 'getFontUrls':
        return await handleGetFontUrls(event);
      default:
        return errRes('UNKNOWN_ACTION', '未知操作: ' + action);
    }
  } catch (error) {
    console.error('[coupleSync]', action, error);
    return errRes('SERVER_ERROR', String((error && error.message) || error || '服务异常'));
  }
};
