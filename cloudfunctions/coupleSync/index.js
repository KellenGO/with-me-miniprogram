const cloud = require('wx-server-sdk');
const crypto = require('crypto');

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
    .orderBy('_createdAt', 'asc')
    .limit(1)
    .get();
  const doc = res.data && res.data[0];
  if (!doc) return null;
  const role = doc.slotAOpenid === openid ? 'A' : 'B';
  return { doc: doc, role: role };
}

async function fetchCollectionByCouple(colName, coupleId) {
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
    if (chunk.length < PAGE || skip >= 5000) break;
    skip += PAGE;
  }
  return out;
}

async function cleanupSpaceRecords(coupleId) {
  if (!coupleId) return;
  const cols = Array.from(DATA_COLS);
  for (let i = 0; i < cols.length; i += 1) {
    const colName = cols[i];
    try {
      for (let batch = 0; batch < 50; batch += 1) {
        const res = await db
          .collection(colName)
          .where({ coupleId: coupleId })
          .limit(100)
          .get();
        const docs = (res && res.data) || [];
        if (docs.length === 0) break;
        for (let j = 0; j < docs.length; j += 1) {
          await db.collection(colName).doc(docs[j]._id).remove().catch(function () {});
        }
        if (docs.length < 100) break;
      }
    } catch (e) {
      /* 忽略清理异常 */
    }
  }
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

function translateItem(item, role, space) {
  const out = Object.assign({}, item);
  delete out._openid;
  delete out._creatorOpenid;
  if (out.who === 'momo' || out.who === 'ta') {
    out.who = translateWho(out.who, role);
  }
  if (out.from === 'momo' || out.from === 'ta') {
    out.from = translateWho(out.from, role);
  }
  if (out.kind === 'footprint') {
    const note = function (slot) {
      const value = item['footprintNote' + slot];
      const member = space['slot' + slot + 'Openid'];
      return value && member && value.author === member ? value.text : '';
    };
    const font = function (slot) {
      const value = item['footprintNote' + slot];
      const member = space['slot' + slot + 'Openid'];
      return value && member && value.author === member && typeof value.fontId === 'string'
        ? value.fontId
        : '';
    };
    out.footprintNotes = { momo: note(role), ta: note(role === 'A' ? 'B' : 'A') };
    out.footprintFonts = { momo: font(role), ta: font(role === 'A' ? 'B' : 'A') };
    out.canDeleteFootprint = item._creatorOpenid === space['slot' + role + 'Openid'];
    delete out.footprintNoteA;
    delete out.footprintNoteB;
    delete out.footprintRequest;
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
  if (collection === 'message' || collection === 'timeline' || collection === 'course') {
    if (item._creatorOpenid) return item._creatorOpenid === openid;
    if (collection === 'message') {
      const sender = item.from === 'ta' || item.who === 'ta' ? 'ta' : 'momo';
      return sender === myStorageWho;
    }
    return !item.who || item.who === myStorageWho;
  }
  return true;
}

function mergeStatusHistory(existingList, incomingList, role) {
  const map = {};
  const addEntry = function (entry, needTranslate) {
    if (!entry || !entry.at) return;
    if (needTranslate && entry.who === 'ta') return;
    const who = needTranslate ? toStorageWho('momo', role) : entry.who === 'ta' ? 'ta' : 'momo';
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

  // 若此前仅在空单人空间里等待，加入成功后清理旧的单人占位记录及其数据
  if (existing && existing.doc._id !== target._id) {
    const oldDoc = existing.doc;
    const otherSlot = existing.role === 'A' ? oldDoc.slotBOpenid : oldDoc.slotAOpenid;
    if (!otherSlot) {
      await db.collection(COUPLE_COL).doc(oldDoc._id).remove().catch(function () {});
      await cleanupSpaceRecords(oldDoc._id).catch(function () {});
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
    await cleanupSpaceRecords(doc._id);
    return { ok: true };
  }

  const isA = found.role === 'A';
  const myPrefix = isA ? 'momo' : 'ta';
  const myCap = isA ? 'Momo' : 'Ta';
  const inviteCode = await generateUniqueCode();
  await db.collection(COUPLE_COL).doc(doc._id).update({
    data: {
      [slotField]: '',
      inviteCode: inviteCode,
      [myPrefix + 'Name']: '',
      [myPrefix + 'Avatar']: '',
      [myPrefix + 'Bio']: '',
      [myPrefix + 'Gender']: '',
      [myPrefix + 'Theme']: '',
      [myPrefix + 'Skin']: '',
      ['status' + myCap]: { kind: 'idle', text: '', at: 0 },
      ['statusAuto' + myCap]: null,
      ['schedule' + myCap]: null,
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

function canReadTimeline(item, openid, role, now) {
  if (item && item._creatorOpenid) {
    if (item._creatorOpenid === openid) return true;
  } else if (translateWho(item && item.who, role) === 'momo') {
    return true;
  }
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
    item: item && canReadTimeline(item, openid, found.role, Date.now()) ? translateItem(item, found.role, found.doc) : null,
  };
}

async function handleFetchAll(openid, event) {
  const colName = String((event && event.collection) || '');
  if (!DATA_COLS.has(colName)) return errRes('INVALID_COLLECTION', '无效集合');

  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const coupleId = found.doc._id;
  const role = found.role;
  const out = await fetchCollectionByCouple(colName, coupleId);

  const nowMs = Date.now();
  const filtered =
    colName === 'timeline'
      ? out.filter(function (item) {
          return canReadTimeline(item, openid, role, nowMs);
        })
      : out;

  return {
    ok: true,
    list: filtered.map(function (item) {
      return translateItem(item, role, found.doc);
    }),
  };
}

async function handleAddItem(openid, event) {
  const colName = String((event && event.collection) || '');
  if (!DATA_COLS.has(colName)) return errRes('INVALID_COLLECTION', '无效集合');
  if (event.data && event.data.kind === 'footprint') return errRes('INVALID_ARGS', '请通过足迹入口保存');

  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const payload = Object.assign(toStorageData(event && event.data, found.role), {
    coupleId: found.doc._id,
    _creatorOpenid: openid,
    _createdAt: Date.now(),
  });
  if (colName === 'message' || colName === 'timeline' || colName === 'course') {
    payload.who = toStorageWho('momo', found.role);
    if (colName === 'message') {
      payload.from = payload.who;
    }
  }
  const res = await db.collection(colName).add({ data: payload });
  return {
    ok: true,
    item: translateItem(Object.assign({ _id: res._id }, payload), found.role, found.doc),
  };
}

async function handleUpdateItem(openid, event) {
  const colName = String((event && event.collection) || '');
  const id = String((event && event.id) || '');
  if (!DATA_COLS.has(colName) || !id) return errRes('INVALID_ARGS', '参数无效');

  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  let existing = null;
  try {
    const existingRes = await db.collection(colName).doc(id).get();
    existing = existingRes && existingRes.data;
  } catch (e) {
    existing = null;
  }
  if (!existing || existing.coupleId !== found.doc._id) {
    return errRes('FORBIDDEN', '无权修改该记录');
  }
  if (existing.kind === 'footprint' || (event.data && event.data.kind === 'footprint')) {
    return errRes('INVALID_ARGS', '请通过足迹入口保存');
  }

  if (!ownsRecord(colName, existing, openid, found.role)) {
    return errRes('FORBIDDEN', '只能修改自己的记录');
  }

  const payload = Object.assign(toStorageData(event && event.data, found.role), {
    _updatedAt: Date.now(),
  });
  if (colName === 'message' || colName === 'timeline' || colName === 'course') {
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

  let existing = null;
  try {
    const existingRes = await db.collection(colName).doc(id).get();
    existing = existingRes && existingRes.data;
  } catch (e) {
    existing = null;
  }
  if (!existing || existing.coupleId !== found.doc._id) {
    return errRes('FORBIDDEN', '无权删除该记录');
  }
  if (existing.kind === 'footprint') return errRes('INVALID_ARGS', '请通过足迹入口删除');

  if (!ownsRecord(colName, existing, openid, found.role)) {
    return errRes('FORBIDDEN', '只能删除自己的记录');
  }

  await db.collection(colName).doc(id).remove();
  return { ok: true };
}

const JOURNAL_PAPERS = ['ivory', 'blush', 'mist-blue', 'sage', 'honey-kraft', 'violet-gray'];
const JOURNAL_SPACE_PAPERS = ['same', 'clear'].concat(JOURNAL_PAPERS);

function sanitizeFootprintSpace(value, max) {
  const sp = value && typeof value === 'object' ? value : {};
  const sizeNum = typeof sp.size === 'number' && Number.isFinite(sp.size) ? Math.round(sp.size) : 0;
  return {
    size: Math.min(max, Math.max(0, sizeNum)),
    paperId: JOURNAL_SPACE_PAPERS.includes(sp.paperId) ? sp.paperId : 'same',
  };
}

function sanitizeFootprintJournal(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const clamp = (v, min, max, fallback) => (typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(min, v))
    : fallback);
  const paperId = JOURNAL_PAPERS.includes(raw.paperId) ? raw.paperId : 'ivory';
  const textOffset = raw.textOffset === 75 ? 75 : 0;
  const layers = [];
  const keys = new Set();
  if (Array.isArray(raw.layers)) {
    for (let i = 0; i < raw.layers.length && layers.length < 24; i += 1) {
      const item = raw.layers[i];
      if (!item || typeof item.key !== 'string' || !item.key || item.key.length > 48 || keys.has(item.key)) continue;
      if (typeof item.stickerId !== 'string' || !/^[a-z0-9-]{1,36}$/.test(item.stickerId)) continue;
      keys.add(item.key);
      const angle = typeof item.rotation === 'number' && Number.isFinite(item.rotation) ? Math.round(item.rotation) : 0;
      const layer = {
        key: item.key,
        stickerId: item.stickerId,
        size: clamp(item.size, 10, 46, 26),
        rotation: ((angle % 360 + 540) % 360) - 180,
        x: clamp(item.x, -50, 150, 50),
        y: clamp(item.y, -50, 500, 38),
      };
      if (item.underText === true) layer.underText = true;
      layers.push(layer);
    }
  }
  return {
    version: 2,
    paperId,
    textOffset,
    head: sanitizeFootprintSpace(raw.head, 60),
    tail: sanitizeFootprintSpace(raw.tail, 60),
    left: sanitizeFootprintSpace(raw.left, 20),
    right: sanitizeFootprintSpace(raw.right, 20),
    layers,
  };
}

function footprintDetails(data, coupleId) {
  const place = typeof data.place === 'string' ? data.place.trim() : '';
  const date = validDateStr(data.date);
  if (!place || place.length > 28 || !date) return null;
  const prefix = 'couples/' + coupleId + '/timeline/';
  const focus = value => Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 50;
  const rawPhotos = Array.isArray(data.photos)
    ? data.photos
    : (data.cover ? [data.cover] : []);
  if (rawPhotos.length > 9) return null;
  const photos = [];
  for (let i = 0; i < rawPhotos.length; i += 1) {
    const p = rawPhotos[i];
    const url = p && typeof p.url === 'string' ? p.url : '';
    const path = parseCloudFile(url);
    if (!path.startsWith(prefix) || !/^footprint-[a-z0-9.-]+$/.test(path.slice(prefix.length))) return null;
    photos.push({ url, x: focus(p.x), y: focus(p.y) });
  }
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
  const journal = sanitizeFootprintJournal(data.journal);
  return {
    place,
    title: place,
    date,
    photoUrl: photos[0] ? photos[0].url : '',
    photos,
    mood,
    pinnedAt,
    templateId,
    align,
    stickerId,
    stickerSide,
    journal,
  };
}

async function handleMutateFootprint(openid, event) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');
  const coupleId = found.doc._id;
  const data = event.data || {};
  const op = event.operation;
  const records = db.collection('timeline');
  const now = Date.now();
  const noteKey = 'footprintNote' + found.role;
  const fontId = typeof data.fontId === 'string' && /^[a-z0-9-]{0,24}$/.test(data.fontId)
    ? data.fontId
    : '';
  const note = {
    author: openid,
    text: typeof data.text === 'string' ? data.text.trim().slice(0, 2000) : '',
    fontId,
  };
  const details = op === 'create' || op === 'details' ? footprintDetails(data, coupleId) : null;
  if ((op === 'create' || op === 'details') && !details) return errRes('INVALID_ARGS', '地点、日期或封面无效');
  if (op === 'create') {
    if (typeof data.requestId !== 'string' || !/^[a-z0-9]{8,32}$/.test(data.requestId)) {
      return errRes('INVALID_ARGS', '参数无效');
    }
    const scope = { coupleId, _creatorOpenid: openid, kind: 'footprint', footprintRequest: data.requestId };
    const { data: matches } = await records.where(scope).limit(1).get();
    if (matches[0]) return { ok: true, item: translateItem(matches[0], found.role, found.doc) };
    const payload = Object.assign(details, scope, {
      who: toStorageWho('momo', found.role), visibility: 'both', _createdAt: now,
      footprintRevision: 0, [noteKey]: note,
    });
    // The same request can reach two function instances before either lookup sees it.
    payload._id = crypto.createHash('sha256').update(JSON.stringify([coupleId, openid, data.requestId])).digest('hex').slice(0, 32);
    try {
      await records.add({ data: payload });
    } catch (error) {
      const retry = await records.where(scope).limit(1).get();
      if (!retry.data[0]) throw error;
      return { ok: true, item: translateItem(retry.data[0], found.role, found.doc) };
    }
    return { ok: true, item: translateItem(payload, found.role, found.doc) };
  }

  if (typeof event.id !== 'string' || !event.id || !['note', 'details', 'delete'].includes(op)) {
    return errRes('INVALID_ARGS', '参数无效');
  }
  const scope = { _id: event.id, coupleId, kind: 'footprint' };
  if (op === 'note') {
    // Each identity updates its own field. Neither writer replaces the other writer's note.
    const res = await records.where(scope).update({ data: { [noteKey]: note, _updatedAt: now } });
    return res.stats.updated === 1 ? { ok: true } : errRes('FORBIDDEN', '足迹不存在或已删除');
  }

  const { data: matches } = await records.where(scope).limit(1).get();
  const current = matches[0];
  if (!current) return errRes('FORBIDDEN', '足迹不存在或已删除');
  if (op === 'delete' && !ownsRecord('timeline', current, openid, found.role)) {
    return errRes('FORBIDDEN', '只有创建者可以删除足迹');
  }
  const revision = data.revision;
  if (current.footprintRevision !== revision) return errRes('FOOTPRINT_CONFLICT', '足迹已更新，请重新打开');
  const target = records.where(Object.assign(scope, { footprintRevision: revision }));
  const updateData = op === 'details'
    ? Object.assign(
        details,
        data.includeNote === true ? { [noteKey]: note } : null,
        { footprintRevision: revision + 1, _updatedAt: now }
      )
    : null;
  const result = op === 'delete' ? await target.remove() : await target.update({ data: updateData });
  const changed = op === 'delete' ? result.stats.removed : result.stats.updated;
  if (changed !== 1) return errRes('FOOTPRINT_CONFLICT', '足迹已更新，请重新打开');
  const prevUrls = [];
  if (Array.isArray(current.photos)) {
    current.photos.forEach(p => { if (p && typeof p.url === 'string' && p.url) prevUrls.push(p.url); });
  }
  if (typeof current.photoUrl === 'string' && current.photoUrl) prevUrls.push(current.photoUrl);
  const nextSet = new Set(details && Array.isArray(details.photos) ? details.photos.map(p => p.url) : []);
  const retiredPhotos = Array.from(new Set(prevUrls)).filter(url => op === 'delete' || !nextSet.has(url));
  return op === 'details'
    ? { ok: true, footprintRevision: revision + 1, retiredPhotos, retiredCover: retiredPhotos[0] || '' }
    : { ok: true, retiredPhotos, retiredCover: retiredPhotos[0] || '' };
}

function parseCloudFile(fileID) {
  if (typeof fileID !== 'string') return '';
  const match = /^cloud:\/\/[\w.-]+\/([^\\]+)$/.exec(fileID);
  if (!match) return '';
  const rel = match[1];
  if (!rel || rel.charAt(0) === '/' || rel.indexOf('//') >= 0) return '';
  const parts = rel.split('/');
  for (let i = 0; i < parts.length; i += 1) {
    if (!parts[i] || parts[i] === '.' || parts[i] === '..') return '';
  }
  return rel;
}

async function handleDeleteFiles(openid, event) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const rawList = Array.isArray(event && event.fileList) ? event.fileList.slice(0, 50) : [];
  const prefix = 'couples/' + found.doc._id + '/';
  const allowed = rawList.filter(function (id) {
    const rel = parseCloudFile(id);
    if (!rel || rel.indexOf(prefix) !== 0) return false;
    const sub = rel.slice(prefix.length);
    return (
      /^(?:avatars|milestone|timeline|album)\/[a-z0-9._-]+$/i.test(sub) ||
      /^couple-photos\/\d{4}-\d{2}-\d{2}\/[a-z0-9._-]+$/i.test(sub)
    );
  });

  if (allowed.length === 0) return { ok: true, deleted: 0 };
  const res = await cloud.deleteFile({ fileList: allowed });
  return { ok: true, fileList: res.fileList || [] };
}

async function handleGetAlbumPhotoUrls(openid, event) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const prefix = 'couples/' + found.doc._id + '/couple-photos/';
  const requested = Array.isArray(event && event.fileList) ? event.fileList.slice(0, 50) : [];
  const allowed = requested.filter(function (id) {
    const rel = parseCloudFile(id);
    if (!rel || rel.indexOf(prefix) !== 0) return false;
    return /^\d{4}-\d{2}-\d{2}\/[a-z0-9]+\.[a-z0-9]+$/i.test(rel.slice(prefix.length));
  });
  if (allowed.length === 0) return { ok: true, fileList: [] };

  const res = await cloud.getTempFileURL({ fileList: allowed });
  return { ok: true, fileList: res.fileList || [] };
}

async function handleGetMediaUrls(openid, event) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const prefix = 'couples/' + found.doc._id + '/';
  const requested = Array.isArray(event && event.fileList) ? event.fileList.slice(0, 50) : [];
  const seen = Object.create(null);
  const directAllowed = [];
  const timelineCandidates = [];
  const legacyMilestoneCandidates = [];
  const legacyPhotoCandidates = [];

  for (let i = 0; i < requested.length; i += 1) {
    const id = requested[i];
    if (typeof id !== 'string' || seen[id]) continue;
    seen[id] = true;

    const rel = parseCloudFile(id);
    if (!rel || rel.indexOf('fonts/') === 0) continue;

    if (rel.indexOf('couples/') === 0) {
      if (rel.indexOf(prefix) !== 0) continue;
      const sub = rel.slice(prefix.length);
      if (/^(?:avatars|milestone)\/[a-z0-9._-]+$/i.test(sub)) {
        directAllowed.push(id);
      } else if (/^couple-photos\/\d{4}-\d{2}-\d{2}\/[a-z0-9._-]+$/i.test(sub)) {
        directAllowed.push(id);
      } else if (/^timeline\/[a-z0-9._-]+$/i.test(sub)) {
        timelineCandidates.push(id);
      }
      continue;
    }

    if (id === found.doc.momoAvatar || id === found.doc.taAvatar) {
      directAllowed.push(id);
    } else if (/^timeline\/[a-z0-9._-]+$/i.test(rel)) {
      timelineCandidates.push(id);
    } else if (/^milestone\/[a-z0-9._-]+$/i.test(rel)) {
      legacyMilestoneCandidates.push(id);
    } else if (/^couple-photos\/\d{4}-\d{2}-\d{2}\/[a-z0-9._-]+$/i.test(rel)) {
      legacyPhotoCandidates.push(id);
    }
  }

  const allowed = directAllowed.slice();
  const nowMs = Date.now();

  if (timelineCandidates.length > 0) {
    const items = await fetchCollectionByCouple('timeline', found.doc._id);
    const visibleUrls = new Set();
    items.forEach(function (item) {
      if (!canReadTimeline(item, openid, found.role, nowMs)) return;
      if (typeof item.photoUrl === 'string' && item.photoUrl) visibleUrls.add(item.photoUrl);
      if (Array.isArray(item.photos)) {
        item.photos.forEach(function (p) {
          if (p && typeof p.url === 'string' && p.url) visibleUrls.add(p.url);
        });
      }
    });
    timelineCandidates.forEach(function (id) {
      if (visibleUrls.has(id)) allowed.push(id);
    });
  }

  if (legacyMilestoneCandidates.length > 0) {
    const milestones = await fetchCollectionByCouple('milestone', found.doc._id);
    const bgUrls = new Set();
    milestones.forEach(function (m) {
      if (typeof m.bgImage === 'string' && m.bgImage) bgUrls.add(m.bgImage);
    });
    legacyMilestoneCandidates.forEach(function (id) {
      if (bgUrls.has(id)) allowed.push(id);
    });
  }

  if (legacyPhotoCandidates.length > 0) {
    const photos = await fetchCollectionByCouple('photo', found.doc._id);
    const photoIds = new Set();
    photos.forEach(function (p) {
      if (typeof p.fileID === 'string' && p.fileID) photoIds.add(p.fileID);
    });
    legacyPhotoCandidates.forEach(function (id) {
      if (photoIds.has(id)) allowed.push(id);
    });
  }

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
      case 'mutateFootprint':
        return await handleMutateFootprint(openid, event);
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
      case 'getMediaUrls':
        return await handleGetMediaUrls(openid, event);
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
