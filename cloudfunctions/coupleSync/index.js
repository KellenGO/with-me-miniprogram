const cloud = require('wx-server-sdk');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { sealPatch, openRecord, migratePage } = require('./storage-encryption.js');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

const COUPLE_COL = 'couple';
const DATA_COLS = new Set(['milestone', 'timeline', 'photo', 'album', 'course', 'message', 'promise', 'ledger']);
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

async function insertProtected(collection, payload, requestId) {
  if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-z0-9]{8,40}$/.test(requestId))) return null;
  payload._id = requestId
    ? crypto.createHash('sha256').update(JSON.stringify([collection, payload.coupleId, payload._creatorOpenid, requestId])).digest('hex').slice(0, 32)
    : crypto.randomBytes(16).toString('hex');
  const records = db.collection(collection);
  const scope = { _id: payload._id, coupleId: payload.coupleId, _creatorOpenid: payload._creatorOpenid };
  if (requestId) {
    const { data } = await records.where(scope).limit(1).get();
    if (data[0]) return openRecord(collection, data[0]);
  }
  const encrypted = await sealPatch(collection, payload, payload);
  try {
    await records.add({ data: encrypted });
    return payload;
  } catch (error) {
    if (!requestId) throw error;
    const { data } = await records.where(scope).limit(1).get();
    if (!data[0]) throw error;
    return openRecord(collection, data[0]);
  }
}

function requireSupportedSpace(doc) {
  if (doc && doc.encryptionGeneration) {
    throw Object.assign(new Error('此空间需要通过旧版本恢复，请联系管理员'), { code: 'LEGACY_ENCRYPTED_SPACE' });
  }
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

function toMondayDateStr(s) {
  const valid = validDateStr(s);
  if (!valid) return '';
  const date = new Date(valid + 'T00:00:00.000Z');
  const offset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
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
  requireSupportedSpace(doc);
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

async function* matchingPages(collection, scope, projection) {
  const pageSize = 100;
  let after = '';
  for (;;) {
    const criteria = after ? _.and([scope, { _id: _.gt(after) }]) : scope;
    let query = db.collection(collection).where(criteria).orderBy('_id', 'asc').limit(pageSize);
    if (projection) query = query.field(projection);
    const { data } = await query.get();
    yield data;
    if (data.length < pageSize) return;
    after = data[data.length - 1]._id;
  }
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
    termStartMomo: toMondayDateStr(doc['termStart' + myCap]),
    termStartTa: toMondayDateStr(doc['termStart' + taCap]),
    statusHistory: statusHistory,
    _createdAt: doc._createdAt || 0,
    _updatedAt: doc._updatedAt || 0,
  };
  return out;
}

async function buildSession(found) {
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
    serverStorageVerified: process.env.WITHME_STORAGE_VERIFIED === '1',
    profile: translateProfile(await openRecord(COUPLE_COL, doc), found.role),
  };
}

function translateItem(item, role, space) {
  const out = Object.assign({}, item);
  delete out._openid;
  delete out._creatorOpenid;
  delete out._storageRevision;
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

function readPromiseAgree(item, slot, space) {
  const value = item && item['agreed' + slot];
  const member = space && space['slot' + slot + 'Openid'];
  if (!value || !member || value.author !== member) {
    return { agreed: false, at: 0 };
  }
  const at = Number(value.at);
  return {
    agreed: true,
    at: Number.isFinite(at) && at > 0 ? Math.floor(at) : 0,
  };
}

function readPromiseDoneNote(item, slot, space) {
  const value = item && item['doneNote' + slot];
  const member = space && space['slot' + slot + 'Openid'];
  if (!value || !member || value.author !== member || typeof value.text !== 'string') {
    return '';
  }
  return value.text;
}

function translatePromiseItem(item, role, space) {
  const out = translateItem(item, role, space);
  const otherRole = role === 'A' ? 'B' : 'A';
  const myAgree = readPromiseAgree(item, role, space);
  const taAgree = readPromiseAgree(item, otherRole, space);
  const done = item && item.done === true;
  out.who = translateWho(item && item.who, role);
  out.myAgreed = myAgree.agreed;
  out.taAgreed = taAgree.agreed;
  out.myAgreedAt = myAgree.at;
  out.taAgreedAt = taAgree.at;
  out.done = done;
  out.doneDate = done && typeof item.doneDate === 'string' ? item.doneDate : '';
  out.donePhoto = done && typeof item.donePhoto === 'string' ? item.donePhoto : '';
  out.doneNotes = done
    ? {
        momo: readPromiseDoneNote(item, role, space),
        ta: readPromiseDoneNote(item, otherRole, space),
      }
    : { momo: '', ta: '' };
  delete out.agreedA;
  delete out.agreedB;
  delete out.doneNoteA;
  delete out.doneNoteB;
  return out;
}

function toStorageData(data, role) {
  const out = Object.fromEntries(Object.entries(data || {}).filter(([key]) => /^[a-z][a-zA-Z0-9]{0,63}$/.test(key) &&
    !['constructor', 'prototype', 'coupleId', 'footprintRequest', 'footprintRevision', 'footprintNoteA', 'footprintNoteB'].includes(key)));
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
  if (collection === 'message' || collection === 'timeline' || collection === 'course' || collection === 'ledger') {
    if (item._creatorOpenid || item._openid) return (item._creatorOpenid || item._openid) === openid;
    if ((collection === 'timeline' && (item.visibility === 'self' || Number(item.visibleAt) > Date.now())) ||
        (collection === 'ledger' && item.private === true)) return false;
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
    if (normalized.bgImage === '') delete normalized.bgImage;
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
    return Object.assign(await buildSession(existing), { alreadyExists: true });
  }

  const inviteCode = await generateUniqueCode();
  const now = Date.now();
  const doc = {
    _id: crypto.randomBytes(16).toString('hex'),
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
  await db.collection(COUPLE_COL).add({ data: await sealPatch(COUPLE_COL, doc, doc) });
  return buildSession({ doc, role: 'A' });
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
  requireSupportedSpace(target);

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
    .where({ _id: target._id, [slotField]: '', inviteCode: code })
    .update({
      data: await sealPatch(COUPLE_COL, target, {
        [slotField]: openid,
        _updatedAt: Date.now(),
      }),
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
  const result = await db.collection(COUPLE_COL).where({
    _id: found.doc._id,
    slotAOpenid: found.doc.slotAOpenid,
    slotBOpenid: found.doc.slotBOpenid,
  }).update({
    data: await sealPatch(COUPLE_COL, found.doc, { inviteCode: inviteCode, _updatedAt: Date.now() }),
  });
  if (!result || !result.stats || result.stats.updated !== 1) {
    return errRes('SPACE_CHANGED', '配对已变更，请刷新后重试');
  }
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
  const membership = { _id: doc._id, slotAOpenid: doc.slotAOpenid, slotBOpenid: doc.slotBOpenid, inviteCode: doc.inviteCode };
  const result = await db.collection(COUPLE_COL).where(membership).update({
    data: await sealPatch(COUPLE_COL, doc, {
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
      ['termStart' + myCap]: '',
      _updatedAt: Date.now(),
    }),
  });
  if (result.stats.updated !== 1) return errRes('SPACE_CHANGED', '配对已变更，请刷新后重试');
  return { ok: true };
}

async function handleSaveProfile(openid, event, retries = 2) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const stored = found.doc;
  const doc = await openRecord(COUPLE_COL, stored);
  const role = found.role;
  const incoming = (event && event.profile) || {};
  const isA = role === 'A';
  const myPrefix = isA ? 'momo' : 'ta';
  const myCap = isA ? 'Momo' : 'Ta';
  const patch = { _updatedAt: Date.now() };
  const previousStatusBg = mediaReferences('status', doc).filter(Boolean);

  if (incoming.momoName !== undefined) {
    const cleanName = String(incoming.momoName || '').trim().slice(0, 12);
    if (cleanName && !(cleanName === '我' && !doc[myPrefix + 'Name'])) {
      patch[myPrefix + 'Name'] = cleanName;
    }
  }
  if (incoming.momoAvatar !== undefined) {
    const avatar = incoming.momoAvatar || '';
    if (!validMediaReference(avatar, 'couple', doc._id, [doc[myPrefix + 'Avatar']])) return errRes('INVALID_ARGS', '头像路径无效');
    patch[myPrefix + 'Avatar'] = avatar;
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
    if (incoming.statusMomo && typeof incoming.statusMomo === 'object' && incoming.statusMomo.bgImage !== undefined) {
      if (!validMediaReference(incoming.statusMomo.bgImage, 'status', doc._id, previousStatusBg)) {
        return errRes('INVALID_ARGS', '状态背景图路径无效');
      }
    }
    patch['status' + myCap] = incoming.statusMomo;
  }
  if (incoming.statusAutoMomo !== undefined) {
    patch['statusAuto' + myCap] = incoming.statusAutoMomo;
  }
  if (incoming.scheduleMomo !== undefined) {
    patch['schedule' + myCap] = incoming.scheduleMomo;
  }
  if (incoming.termStartMomo !== undefined) {
    const rawTerm = String(incoming.termStartMomo || '').trim();
    if (!rawTerm) {
      patch['termStart' + myCap] = '';
    } else {
      const monday = toMondayDateStr(rawTerm);
      if (monday) patch['termStart' + myCap] = monday;
    }
  }
  if (incoming.startDate !== undefined) {
    const d = validDateStr(incoming.startDate);
    if (d) patch.startDate = d;
  }
  if (Array.isArray(incoming.statusHistory)) {
    for (let i = 0; i < incoming.statusHistory.length; i += 1) {
      const entry = incoming.statusHistory[i];
      if (entry && typeof entry === 'object' && entry.bgImage !== undefined) {
        if (!validMediaReference(entry.bgImage, 'status', doc._id, previousStatusBg)) {
          return errRes('INVALID_ARGS', '状态背景图路径无效');
        }
      }
    }
    patch.statusHistory = mergeStatusHistory(doc.statusHistory, incoming.statusHistory, role);
  }

  const scope = { _id: doc._id, ['slot' + role + 'Openid']: openid,
    _storageRevision: stored._storageRevision || _.exists(false) };
  const result = await db.collection(COUPLE_COL).where(scope).update({ data: await sealPatch(COUPLE_COL, doc, patch) });
  if (result.stats.updated !== 1) {
    if (retries > 0) return handleSaveProfile(openid, event, retries - 1);
    return errRes('WRITE_CONFLICT', '资料已更新，请重试');
  }
  return {
    ok: true,
    profile: translateProfile(Object.assign({}, doc, patch), role),
  };
}

function canReadTimeline(item, openid, role, now) {
  if ((item._creatorOpenid || item._openid) === openid) return true;
  if (item.visibility === 'self') return false;
  const visibleAt = Number(item.visibleAt) || 0;
  return visibleAt <= 0 || now >= visibleAt;
}

const LEDGER_COLOR_KEYS = new Set(['blue', 'pink', 'mint', 'lavender', 'peach', 'teal', 'amber', 'moss']);

function validLedgerIcon(v) {
  return typeof v === 'string' && /^[a-z0-9-]{1,36}$/.test(v) ? v : 'tag';
}

function validLedgerColor(v) {
  return typeof v === 'string' && LEDGER_COLOR_KEYS.has(v) ? v : '';
}

function parseLedgerAmountCents(v) {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 999999999) return 0;
  return n;
}

function canReadLedgerItem(item, openid, role, categories) {
  if (ownsRecord('ledger', item, openid, role)) return true;
  if (item.private === true) return false;
  // A dangling reference can be a write racing with deletion of a private category.
  return item.kind !== 'entry' || !item.categoryId || categories.get(item.categoryId) === false;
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
    item: item && canReadTimeline(item, openid, found.role, Date.now())
      ? translateItem(await openRecord('timeline', item), found.role, found.doc) : null,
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
  let filtered = out;
  if (colName === 'timeline') {
    filtered = out.filter(function (item) {
      return canReadTimeline(item, openid, role, nowMs);
    });
  } else if (colName === 'ledger') {
    const categories = new Map(out.filter(item => item.kind === 'category').map(item => [item._id, item.private === true]));
    const missing = Array.from(new Set(out.filter(item => item.kind === 'entry' && item.categoryId && !categories.has(item.categoryId) &&
      item.private !== true && !ownsRecord('ledger', item, openid, role)).map(item => item.categoryId)));
    for (let i = 0; i < missing.length; i += 50) {
      const { data } = await db.collection('ledger').where({ coupleId, kind: 'category', _id: _.in(missing.slice(i, i + 50)) })
        .limit(50).field({ _id: true, private: true }).get();
      data.forEach(item => categories.set(item._id, item.private === true));
    }
    filtered = out.filter(function (item) {
      return canReadLedgerItem(item, openid, role, categories);
    });
  }

  return {
    ok: true,
    list: await Promise.all(filtered.map(async function (raw) {
      const item = await openRecord(colName, raw);
      return colName === 'promise'
        ? translatePromiseItem(item, role, found.doc)
        : translateItem(item, role, found.doc);
    })),
  };
}

async function handleAddItem(openid, event) {
  const colName = String((event && event.collection) || '');
  if (!DATA_COLS.has(colName)) return errRes('INVALID_COLLECTION', '无效集合');
  if (colName === 'promise') return errRes('INVALID_ARGS', '请通过约定入口操作');
  if (colName === 'ledger') return errRes('INVALID_ARGS', '请通过记账入口操作');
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
    if (colName === 'course' && payload.weeks !== undefined) {
      payload.weeks = normalizeScheduleWeeks(payload.weeks);
    }
  }
  if (!validateItemMedia(colName, found.doc._id, payload)) return errRes('INVALID_ARGS', '图片引用无效');
  const added = await insertProtected(colName, payload, event.requestId);
  if (!added) return errRes('INVALID_ARGS', '请求编号无效');
  return {
    ok: true,
    item: translateItem(added, found.role, found.doc),
  };
}

async function handleUpdateItem(openid, event) {
  const colName = String((event && event.collection) || '');
  const id = String((event && event.id) || '');
  if (!DATA_COLS.has(colName) || !id) return errRes('INVALID_ARGS', '参数无效');
  if (colName === 'promise') return errRes('INVALID_ARGS', '请通过约定入口操作');
  if (colName === 'ledger') return errRes('INVALID_ARGS', '请通过记账入口操作');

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
    if (colName === 'course' && payload.weeks !== undefined) {
      payload.weeks = normalizeScheduleWeeks(payload.weeks);
    }
  }
  if (!validateItemMedia(colName, found.doc._id, payload, existing)) return errRes('INVALID_ARGS', '图片引用无效');
  await openRecord(colName, existing);
  const scope = { _id: id, coupleId: found.doc._id };
  if (colName !== 'course') scope._storageRevision = existing._storageRevision || _.exists(false);
  const result = await db.collection(colName).where(scope).update({ data: await sealPatch(colName, existing, payload) });
  if (result.stats.updated !== 1) return errRes('WRITE_CONFLICT', '记录已更新，请重试');
  return { ok: true };
}

async function handleRemoveItem(openid, event) {
  const colName = String((event && event.collection) || '');
  const id = String((event && event.id) || '');
  if (!DATA_COLS.has(colName) || !id) return errRes('INVALID_ARGS', '参数无效');
  if (colName === 'promise') return errRes('INVALID_ARGS', '请通过约定入口操作');
  if (colName === 'ledger') return errRes('INVALID_ARGS', '请通过记账入口操作');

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
  let voiceUrl = '';
  if (data.voiceUrl !== undefined && data.voiceUrl !== null && data.voiceUrl !== '') {
    if (typeof data.voiceUrl !== 'string') return null;
    const voicePath = parseCloudFile(data.voiceUrl);
    if (!voicePath.startsWith(prefix) || !/^(?:footprint-)?voice-[a-z0-9._-]+\.(?:mp3|m4a|wav|aac)$/i.test(voicePath.slice(prefix.length))) {
      return null;
    }
    voiceUrl = data.voiceUrl;
  }
  const rawVoiceDuration = data.voiceDuration === undefined ? 0 : Number(data.voiceDuration);
  if (data.voiceDuration !== undefined && (!Number.isFinite(rawVoiceDuration) || rawVoiceDuration < 0 || rawVoiceDuration > 600)) {
    return null;
  }
  if (data.voiceName !== undefined && data.voiceName !== null && typeof data.voiceName !== 'string') {
    return null;
  }
  const voiceDuration = voiceUrl ? Math.min(600, Math.max(0, Math.round(rawVoiceDuration))) : 0;
  const voiceName = voiceUrl && typeof data.voiceName === 'string' ? data.voiceName.trim().slice(0, 28) : '';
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
    voiceUrl,
    voiceDuration,
    voiceName,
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
    text: typeof data.text === 'string' ? data.text.trim().slice(0, 5000) : '',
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
    if (matches[0]) return { ok: true, item: translateItem(await openRecord('timeline', matches[0]), found.role, found.doc) };
    const payload = Object.assign(details, scope, {
      who: toStorageWho('momo', found.role), visibility: 'both', _createdAt: now,
      footprintRevision: 0, [noteKey]: note,
    });
    // The same request can reach two function instances before either lookup sees it.
    payload._id = crypto.createHash('sha256').update(JSON.stringify([coupleId, openid, data.requestId])).digest('hex').slice(0, 32);
    const encrypted = await sealPatch('timeline', payload, payload);
    try {
      await records.add({ data: encrypted });
    } catch (error) {
      const retry = await records.where(scope).limit(1).get();
      if (!retry.data[0]) throw error;
      return { ok: true, item: translateItem(await openRecord('timeline', retry.data[0]), found.role, found.doc) };
    }
    return { ok: true, item: translateItem(payload, found.role, found.doc) };
  }

  if (typeof event.id !== 'string' || !event.id || !['note', 'details', 'delete'].includes(op)) {
    return errRes('INVALID_ARGS', '参数无效');
  }
  const scope = { _id: event.id, coupleId, kind: 'footprint' };
  const { data: matches } = await records.where(scope).limit(1).get();
  const current = matches[0];
  if (!current || !canReadTimeline(current, openid, found.role, now)) return errRes('FORBIDDEN', '足迹不存在或已删除');
  await openRecord('timeline', current);
  if (op === 'note') {
    // Each identity updates its own field. Neither writer replaces the other writer's note.
    const res = await records.where(scope).update({ data: await sealPatch('timeline', current, { [noteKey]: note, _updatedAt: now }) });
    return res.stats.updated === 1 ? { ok: true } : errRes('FORBIDDEN', '足迹不存在或已删除');
  }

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
  const result = op === 'delete' ? await target.remove() : await target.update({ data: await sealPatch('timeline', current, updateData) });
  const changed = op === 'delete' ? result.stats.removed : result.stats.updated;
  if (changed !== 1) return errRes('FOOTPRINT_CONFLICT', '足迹已更新，请重新打开');
  const prevUrls = [];
  if (Array.isArray(current.photos)) {
    current.photos.forEach(p => { if (p && typeof p.url === 'string' && p.url) prevUrls.push(p.url); });
  }
  if (typeof current.photoUrl === 'string' && current.photoUrl) prevUrls.push(current.photoUrl);
  if (typeof current.voiceUrl === 'string' && current.voiceUrl) prevUrls.push(current.voiceUrl);
  const nextSet = new Set(details && Array.isArray(details.photos) ? details.photos.map(p => p.url) : []);
  if (details && typeof details.voiceUrl === 'string' && details.voiceUrl) nextSet.add(details.voiceUrl);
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

function parsePromisePinnedAt(val, fallback) {
  if (val === undefined) return fallback;
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return null;
  return Math.floor(val);
}

function validatePromisePhoto(url, coupleId) {
  if (url === undefined || url === null || url === '') return '';
  if (typeof url !== 'string') return null;
  const prefix = 'couples/' + coupleId + '/promise/';
  const rel = parseCloudFile(url);
  if (!rel || rel.indexOf(prefix) !== 0) return null;
  const fileName = rel.slice(prefix.length);
  return /^[a-z0-9._-]+$/i.test(fileName) ? url : null;
}

async function handleMutatePromise(openid, event) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');
  const coupleId = found.doc._id;
  const role = found.role;
  const otherRole = role === 'A' ? 'B' : 'A';
  const op = String((event && event.operation) || '');
  const data = event && event.data && typeof event.data === 'object' ? event.data : {};
  const records = db.collection('promise');
  const now = Date.now();

  if (op === 'create') {
    const title = typeof data.title === 'string' ? data.title.trim() : '';
    if (!title || title.length > 24) {
      return errRes('INVALID_ARGS', '请输入 1 到 24 字的约定名称');
    }
    if (data.note !== undefined && typeof data.note !== 'string') {
      return errRes('INVALID_ARGS', '备注无效');
    }
    const note = typeof data.note === 'string' ? data.note.trim().slice(0, 120) : '';
    const pinnedAt = parsePromisePinnedAt(data.pinnedAt, 0);
    if (pinnedAt === null) {
      return errRes('INVALID_ARGS', '置顶参数无效');
    }
    if (data.createdDate !== undefined && data.createdDate !== '' && !validDateStr(data.createdDate)) {
      return errRes('INVALID_ARGS', '创建日期无效');
    }
    const createdDate = validDateStr(data.createdDate) || todayStr();
    const payload = {
      coupleId: coupleId,
      _creatorOpenid: openid,
      who: toStorageWho('momo', role),
      title: title,
      note: note,
      pinnedAt: pinnedAt,
      createdDate: createdDate,
      ['agreed' + role]: { author: openid, at: now },
      ['agreed' + otherRole]: null,
      done: false,
      doneDate: '',
      donePhoto: '',
      doneNoteA: null,
      doneNoteB: null,
      _createdAt: now,
      _updatedAt: now,
    };
    const added = await insertProtected('promise', payload, event.requestId);
    if (!added) return errRes('INVALID_ARGS', '请求编号无效');
    return {
      ok: true,
      item: translatePromiseItem(added, role, found.doc),
    };
  }

  const id = typeof (event && event.id) === 'string' ? event.id.trim() : '';
  if (!id || !['agree', 'edit', 'fulfill', 'note', 'reopen', 'delete'].includes(op)) {
    return errRes('INVALID_ARGS', '参数无效');
  }

  let existing = null;
  try {
    const existingRes = await records.doc(id).get();
    existing = existingRes && existingRes.data;
  } catch (e) {
    existing = null;
  }
  if (!existing || existing.coupleId !== coupleId) {
    return errRes('FORBIDDEN', '约定不存在或无权操作');
  }
  const scope = { _id: id, coupleId };
  const current = records.where(Object.assign({}, scope, { _storageRevision: existing._storageRevision || _.exists(false) }));
  existing = await openRecord('promise', existing);

  if (op === 'agree') {
    const agreeKey = 'agreed' + role;
    const currentAgree = existing[agreeKey];
    if (currentAgree && currentAgree.author === openid) {
      return {
        ok: true,
        item: translatePromiseItem(existing, role, found.doc),
      };
    }
    const agreeValue = { author: openid, at: now };
    const patch = {
      [agreeKey]: agreeValue,
      _updatedAt: now,
    };
    const updateData = await sealPatch('promise', existing, patch);
    updateData[agreeKey] = _.set(agreeValue);
    const result = await records.where(scope).update({ data: updateData });
    if (result.stats.updated !== 1) return errRes('WRITE_CONFLICT', '约定已更新，请重试');
    return {
      ok: true,
      item: translatePromiseItem(Object.assign({}, existing, patch), role, found.doc),
    };
  }

  if (op === 'edit') {
    const title = typeof data.title === 'string' ? data.title.trim() : '';
    if (!title || title.length > 24) {
      return errRes('INVALID_ARGS', '请输入 1 到 24 字的约定名称');
    }
    if (data.note !== undefined && typeof data.note !== 'string') {
      return errRes('INVALID_ARGS', '备注无效');
    }
    const note = data.note === undefined ? String(existing.note || '') : data.note.trim().slice(0, 120);
    const pinnedAt = parsePromisePinnedAt(data.pinnedAt, Number(existing.pinnedAt) || 0);
    if (pinnedAt === null) {
      return errRes('INVALID_ARGS', '置顶参数无效');
    }
    const patch = {
      title: title,
      note: note,
      pinnedAt: pinnedAt,
      _updatedAt: now,
    };
    let retiredPhoto = '';
    if (existing.done === true) {
      if (data.doneDate !== undefined) {
        const cleanDate = validDateStr(data.doneDate);
        if (data.doneDate && !cleanDate) {
          return errRes('INVALID_ARGS', '兑现日期无效');
        }
        patch.doneDate = cleanDate || existing.doneDate || todayStr();
      }
      if (data.donePhoto !== undefined) {
        const nextPhoto = validatePromisePhoto(data.donePhoto, coupleId);
        if (nextPhoto === null) {
          return errRes('INVALID_ARGS', '照片路径无效');
        }
        if (existing.donePhoto && existing.donePhoto !== nextPhoto) {
          retiredPhoto = existing.donePhoto;
        }
        patch.donePhoto = nextPhoto;
      }
      if (data.myNote !== undefined) {
        const myText = typeof data.myNote === 'string' ? data.myNote.trim().slice(0, 80) : '';
        patch['doneNote' + role] = { author: openid, text: myText };
      }
    }
    const result = await current.update({ data: await sealPatch('promise', existing, patch) });
    if (result.stats.updated !== 1) return errRes('WRITE_CONFLICT', '约定已更新，请重试');
    return {
      ok: true,
      item: translatePromiseItem(Object.assign({}, existing, patch), role, found.doc),
      retiredPhoto: retiredPhoto,
    };
  }

  if (op === 'fulfill') {
    if (data.doneDate !== undefined && data.doneDate !== '' && !validDateStr(data.doneDate)) {
      return errRes('INVALID_ARGS', '兑现日期无效');
    }
    const doneDate = validDateStr(data.doneDate) || todayStr();
    let nextPhoto = existing.donePhoto || '';
    if (data.donePhoto !== undefined) {
      nextPhoto = validatePromisePhoto(data.donePhoto, coupleId);
      if (nextPhoto === null) {
        return errRes('INVALID_ARGS', '照片路径无效');
      }
    }
    const retiredPhoto = existing.donePhoto && existing.donePhoto !== nextPhoto ? existing.donePhoto : '';
    const patch = {
      done: true,
      doneDate: doneDate,
      donePhoto: nextPhoto,
      _updatedAt: now,
    };
    if (data.myNote !== undefined) {
      const myText = typeof data.myNote === 'string' ? data.myNote.trim().slice(0, 80) : '';
      patch['doneNote' + role] = { author: openid, text: myText };
    }
    const result = await current.update({ data: await sealPatch('promise', existing, patch) });
    if (result.stats.updated !== 1) return errRes('WRITE_CONFLICT', '约定已更新，请重试');
    return {
      ok: true,
      item: translatePromiseItem(Object.assign({}, existing, patch), role, found.doc),
      retiredPhoto: retiredPhoto,
    };
  }

  if (op === 'note') {
    if (existing.done !== true) {
      return errRes('INVALID_ARGS', '约定尚未兑现');
    }
    const myText = typeof data.myNote === 'string' ? data.myNote.trim().slice(0, 80) : '';
    const patch = {
      ['doneNote' + role]: { author: openid, text: myText },
      _updatedAt: now,
    };
    const result = await records.where(Object.assign({}, scope, { done: true })).update({ data: await sealPatch('promise', existing, patch) });
    if (result.stats.updated !== 1) return errRes('WRITE_CONFLICT', '约定已更新，请重试');
    return {
      ok: true,
      item: translatePromiseItem(Object.assign({}, existing, patch), role, found.doc),
    };
  }

  if (op === 'reopen') {
    const retiredPhoto = existing.donePhoto || '';
    const patch = {
      done: false,
      doneDate: '',
      donePhoto: '',
      doneNoteA: null,
      doneNoteB: null,
      _updatedAt: now,
    };
    const result = await current.update({ data: await sealPatch('promise', existing, patch) });
    if (result.stats.updated !== 1) return errRes('WRITE_CONFLICT', '约定已更新，请重试');
    return {
      ok: true,
      item: translatePromiseItem(Object.assign({}, existing, patch), role, found.doc),
      retiredPhoto: retiredPhoto,
    };
  }

  const retiredPhoto = existing.donePhoto || '';
  const result = await current.remove();
  if (result.stats.removed !== 1) return errRes('WRITE_CONFLICT', '约定已更新，请重试');
  return {
    ok: true,
    retiredPhoto: retiredPhoto,
  };
}

function validateLedgerCategoryData(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const name = typeof src.name === 'string' ? src.name.trim() : '';
  if (!name || name.length > 16) {
    return { error: errRes('INVALID_ARGS', '请输入 1 到 16 字的分类名称') };
  }
  return {
    name: name,
    icon: validLedgerIcon(src.icon),
    color: validLedgerColor(src.color),
    private: Boolean(src.private),
  };
}

async function resolveLedgerCategoryForWrite(records, spaceDoc, openid, role, data, now, requestId) {
  const coupleId = spaceDoc._id;
  if (data.newCategory && typeof data.newCategory === 'object') {
    const catCheck = validateLedgerCategoryData(data.newCategory);
    if (catCheck.error) return { error: catCheck.error };
    const catPayload = {
      coupleId: coupleId,
      _creatorOpenid: openid,
      who: toStorageWho('momo', role),
      kind: 'category',
      name: catCheck.name,
      icon: catCheck.icon,
      color: catCheck.color,
      private: catCheck.private,
      _createdAt: now,
      _updatedAt: now,
    };
    const catReqId = typeof requestId === 'string' && /^[a-z0-9]{8,36}$/.test(requestId)
      ? requestId + 'cat'
      : undefined;
    const addedCat = await insertProtected('ledger', catPayload, catReqId);
    if (!addedCat) return { error: errRes('INVALID_ARGS', '请求编号无效') };
    return {
      categoryId: addedCat._id,
      categoryName: addedCat.name,
      categoryIcon: addedCat.icon,
      categoryColor: addedCat.color,
      createdCategory: translateItem(addedCat, role, spaceDoc),
    };
  }

  const cid = typeof data.categoryId === 'string' ? data.categoryId.trim() : '';
  if (!cid) {
    return {
      categoryId: '',
      categoryName: '',
      categoryIcon: 'tag',
      categoryColor: '',
      createdCategory: null,
    };
  }

  let cat = null;
  try {
    const catRes = await records.doc(cid).get();
    cat = catRes && catRes.data;
  } catch (e) {
    cat = null;
  }
  if (!cat || cat.coupleId !== coupleId || cat.kind !== 'category') {
    return { error: errRes('FORBIDDEN', '分类不存在或无权使用') };
  }
  if (!ownsRecord('ledger', cat, openid, role)) {
    return { error: errRes('FORBIDDEN', '只能选择自己的分类') };
  }
  if (cat._deleting) return { error: errRes('WRITE_CONFLICT', '分类正在删除，请重新选择') };
  cat = await openRecord('ledger', cat);
  return {
    categoryId: cat._id,
    categoryName: String(cat.name || '').trim().slice(0, 16),
    categoryIcon: validLedgerIcon(cat.icon),
    categoryColor: validLedgerColor(cat.color),
    createdCategory: null,
  };
}

async function handleMutateLedger(openid, event) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');
  const coupleId = found.doc._id;
  const role = found.role;
  const op = String((event && event.operation) || '');
  const data = event && event.data && typeof event.data === 'object' ? event.data : {};
  const records = db.collection('ledger');
  const now = Date.now();

  if (op === 'createCategory') {
    const catCheck = validateLedgerCategoryData(data);
    if (catCheck.error) return catCheck.error;
    const payload = {
      coupleId: coupleId,
      _creatorOpenid: openid,
      who: toStorageWho('momo', role),
      kind: 'category',
      name: catCheck.name,
      icon: catCheck.icon,
      color: catCheck.color,
      private: catCheck.private,
      _createdAt: now,
      _updatedAt: now,
    };
    const added = await insertProtected('ledger', payload, event.requestId);
    if (!added) return errRes('INVALID_ARGS', '请求编号无效');
    return {
      ok: true,
      item: translateItem(added, role, found.doc),
    };
  }

  if (op === 'createEntry') {
    const amountCents = parseLedgerAmountCents(data.amountCents);
    if (!amountCents) {
      return errRes('INVALID_ARGS', '请输入有效金额');
    }
    if (data.title !== undefined && typeof data.title !== 'string') {
      return errRes('INVALID_ARGS', '名称无效');
    }
    if (data.note !== undefined && typeof data.note !== 'string') {
      return errRes('INVALID_ARGS', '备注无效');
    }
    if (data.date !== undefined && data.date !== '' && !validDateStr(data.date)) {
      return errRes('INVALID_ARGS', '日期无效');
    }
    const date = validDateStr(data.date) || todayStr();
    const type = data.type === 'income' ? 'income' : 'expense';
    const title = typeof data.title === 'string' ? data.title.trim().slice(0, 30) : '';
    const note = typeof data.note === 'string' ? data.note.trim().slice(0, 120) : '';

    const resolvedCat = await resolveLedgerCategoryForWrite(records, found.doc, openid, role, data, now, event.requestId);
    if (resolvedCat.error) return resolvedCat.error;

    const payload = {
      coupleId: coupleId,
      _creatorOpenid: openid,
      who: toStorageWho('momo', role),
      kind: 'entry',
      type: type,
      amountCents: amountCents,
      title: title,
      note: note,
      date: date,
      monthKey: date.slice(0, 7),
      categoryId: resolvedCat.categoryId,
      categoryName: resolvedCat.categoryName,
      categoryIcon: resolvedCat.categoryIcon,
      categoryColor: resolvedCat.categoryColor,
      private: Boolean(data.private),
      _createdAt: now,
      _updatedAt: now,
    };
    const added = await insertProtected('ledger', payload, event.requestId);
    if (!added) return errRes('INVALID_ARGS', '请求编号无效');
    return {
      ok: true,
      item: translateItem(added, role, found.doc),
      createdCategory: resolvedCat.createdCategory,
    };
  }

  const id = typeof (event && event.id) === 'string' ? event.id.trim() : '';
  if (!id || !['updateCategory', 'deleteCategory', 'updateEntry', 'deleteEntry'].includes(op)) {
    return errRes('INVALID_ARGS', '参数无效');
  }

  let existing = null;
  try {
    const existingRes = await records.doc(id).get();
    existing = existingRes && existingRes.data;
  } catch (e) {
    existing = null;
  }

  if (op === 'updateCategory' || op === 'deleteCategory') {
    if (!existing || existing.coupleId !== coupleId || existing.kind !== 'category') {
      return errRes('FORBIDDEN', '分类不存在或无权操作');
    }
    if (!ownsRecord('ledger', existing, openid, role)) {
      return errRes('FORBIDDEN', op === 'updateCategory' ? '只能修改自己的分类' : '只能删除自己的分类');
    }
    const scope = { _id: id, coupleId: coupleId };
    let current = records.where(Object.assign({}, scope, { _storageRevision: existing._storageRevision || _.exists(false) }));
    const deleting = existing._deleting === true;
    existing = await openRecord('ledger', existing);

    if (op === 'updateCategory') {
      if (deleting) return errRes('WRITE_CONFLICT', '分类正在删除，请重试删除');
      const catCheck = validateLedgerCategoryData(data);
      if (catCheck.error) return catCheck.error;
      const patch = {
        name: catCheck.name,
        icon: catCheck.icon,
        color: catCheck.color,
        private: catCheck.private,
        _updatedAt: now,
      };
      const result = await current.update({ data: await sealPatch('ledger', existing, patch) });
      if (result.stats.updated !== 1) return errRes('WRITE_CONFLICT', '分类已更新，请重试');
      return {
        ok: true,
        item: translateItem(Object.assign({}, existing, patch), role, found.doc),
      };
    }

    // Keep the category visibility fixed while moving its entries. A retry can resume a partial deletion.
    if (!deleting) {
      const lock = await sealPatch('ledger', existing, { _deleting: true });
      const result = await current.update({ data: lock });
      if (result.stats.updated !== 1) return errRes('WRITE_CONFLICT', '分类已更新，请重试');
      current = records.where(Object.assign({}, scope, { _storageRevision: lock._storageRevision }));
    }
    const entryScope = { coupleId, kind: 'entry', categoryId: id };
    let detachedCount = 0;
    for await (const page of matchingPages('ledger', entryScope)) {
      for (const rawEntry of page) {
        if (!ownsRecord('ledger', rawEntry, openid, role)) continue;
        const opened = await openRecord('ledger', rawEntry);
        const detachPatch = {
          categoryId: '',
          categoryName: existing.name || '',
          categoryIcon: validLedgerIcon(existing.icon),
          categoryColor: validLedgerColor(existing.color),
          private: opened.private === true || existing.private === true,
          _updatedAt: now,
        };
        if (detachPatch.private && !rawEntry._creatorOpenid && !rawEntry._openid) detachPatch._creatorOpenid = openid;
        const result = await records.where(Object.assign({}, entryScope, {
          _id: rawEntry._id, _storageRevision: rawEntry._storageRevision || _.exists(false),
        })).update({ data: await sealPatch('ledger', opened, detachPatch) });
        if (result.stats.updated !== 1) return errRes('WRITE_CONFLICT', '关联账目已更新，请重试删除');
        detachedCount += 1;
      }
    }
    const delResult = await current.remove();
    if (delResult.stats.removed !== 1) return errRes('WRITE_CONFLICT', '分类已更新，请重试');
    return {
      ok: true,
      detachedCount: detachedCount,
    };
  }

  if (!existing || existing.coupleId !== coupleId || existing.kind !== 'entry') {
    return errRes('FORBIDDEN', '账目不存在或无权操作');
  }
  if (!ownsRecord('ledger', existing, openid, role)) {
    return errRes('FORBIDDEN', op === 'updateEntry' ? '只能修改自己的账目' : '只能删除自己的账目');
  }
  const scope = { _id: id, coupleId: coupleId };
  const current = records.where(Object.assign({}, scope, { _storageRevision: existing._storageRevision || _.exists(false) }));
  existing = await openRecord('ledger', existing);

  if (op === 'deleteEntry') {
    const delResult = await current.remove();
    if (delResult.stats.removed !== 1) return errRes('WRITE_CONFLICT', '账目已更新，请重试');
    return { ok: true };
  }

  const amountCents = data.amountCents !== undefined
    ? parseLedgerAmountCents(data.amountCents)
    : parseLedgerAmountCents(existing.amountCents);
  if (!amountCents) {
    return errRes('INVALID_ARGS', '请输入有效金额');
  }
  if (data.title !== undefined && typeof data.title !== 'string') {
    return errRes('INVALID_ARGS', '名称无效');
  }
  if (data.note !== undefined && typeof data.note !== 'string') {
    return errRes('INVALID_ARGS', '备注无效');
  }
  if (data.date !== undefined && data.date !== '' && !validDateStr(data.date)) {
    return errRes('INVALID_ARGS', '日期无效');
  }

  const nextDate = data.date !== undefined ? (validDateStr(data.date) || existing.date || todayStr()) : (existing.date || todayStr());
  const nextType = data.type !== undefined ? (data.type === 'income' ? 'income' : 'expense') : (existing.type === 'income' ? 'income' : 'expense');
  const nextTitle = data.title !== undefined ? data.title.trim().slice(0, 30) : String(existing.title || '');
  const nextNote = data.note !== undefined ? data.note.trim().slice(0, 120) : String(existing.note || '');
  const nextPrivate = data.private !== undefined ? Boolean(data.private) : Boolean(existing.private);

  let catFields = {
    categoryId: existing.categoryId || '',
    categoryName: existing.categoryName || '',
    categoryIcon: validLedgerIcon(existing.categoryIcon),
    categoryColor: validLedgerColor(existing.categoryColor),
    createdCategory: null,
  };
  if (data.newCategory !== undefined || data.categoryId !== undefined) {
    catFields = await resolveLedgerCategoryForWrite(records, found.doc, openid, role, data, now, event.requestId);
    if (catFields.error) return catFields.error;
  }

  const patch = {
    type: nextType,
    amountCents: amountCents,
    title: nextTitle,
    note: nextNote,
    date: nextDate,
    monthKey: nextDate.slice(0, 7),
    categoryId: catFields.categoryId,
    categoryName: catFields.categoryName,
    categoryIcon: catFields.categoryIcon,
    categoryColor: catFields.categoryColor,
    private: nextPrivate,
    _updatedAt: now,
  };
  const updResult = await current.update({ data: await sealPatch('ledger', existing, patch) });
  if (updResult.stats.updated !== 1) return errRes('WRITE_CONFLICT', '账目已更新，请重试');
  return {
    ok: true,
    item: translateItem(Object.assign({}, existing, patch), role, found.doc),
    createdCategory: catFields.createdCategory,
  };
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
      /^(?:avatars|milestone|timeline|album|schedule-import|promise|status)\/[a-z0-9._-]+$/i.test(sub) ||
      /^couple-photos\/\d{4}-\d{2}-\d{2}\/[a-z0-9._-]+$/i.test(sub)
    );
  });

  const { visible, blocked } = await referencedMedia(found, allowed, openid);
  const unused = allowed.filter(id => !visible.has(id) && !blocked.has(id));
  if (unused.length === 0) return { ok: true, deleted: 0 };
  const res = await cloud.deleteFile({ fileList: unused });
  return { ok: true, fileList: res.fileList || [] };
}

const MEDIA_MAX_AGE = 600;
const MEDIA_PROJECTIONS = {
  timeline: { _id: true, _openid: true, _creatorOpenid: true, visibility: true, visibleAt: true, photoUrl: true, photos: true, voiceUrl: true },
  milestone: { _id: true, bgImage: true },
  photo: { _id: true, fileID: true },
  promise: { _id: true, done: true, donePhoto: true },
};
const MEDIA_FIELDS = { milestone: 'bgImage', photo: 'fileID', promise: 'donePhoto' };

function mediaCollection(fileID, coupleId) {
  const path = parseCloudFile(fileID);
  const root = 'couples/' + coupleId + '/';
  if (path.startsWith('couples/') && !path.startsWith(root)) return '';
  const scoped = path.startsWith(root);
  const relative = scoped ? path.slice(root.length) : path;
  if (/^avatars\/[a-z0-9._-]+$/i.test(relative)) return 'couple';
  if (/^timeline\/[a-z0-9._-]+$/i.test(relative)) return 'timeline';
  if (/^milestone\/[a-z0-9._-]+$/i.test(relative)) return 'milestone';
  if (/^couple-photos\/\d{4}-\d{2}-\d{2}\/[a-z0-9._-]+$/i.test(relative)) return 'photo';
  if (scoped && /^promise\/[a-z0-9._-]+$/i.test(relative)) return 'promise';
  if (scoped && /^status\/[a-z0-9._-]+$/i.test(relative)) return 'status';
  return '';
}

function mediaReferences(collection, item) {
  switch (collection) {
    case 'couple': return [item.momoAvatar, item.taAvatar];
    case 'status': return [
      item && item.statusMomo && item.statusMomo.bgImage,
      item && item.statusTa && item.statusTa.bgImage,
    ].concat((Array.isArray(item && item.statusHistory) ? item.statusHistory : []).map(entry => entry && entry.bgImage));
    case 'timeline': return [item.photoUrl, item.voiceUrl].concat((Array.isArray(item.photos) ? item.photos : []).map(photo => photo && photo.url));
    case 'milestone': return [item.bgImage];
    case 'photo': return [item.fileID];
    case 'promise': return item.done === true ? [item.donePhoto] : [];
    default: return [];
  }
}

function validMediaReference(value, collection, coupleId, previous) {
  if (value === '') return true;
  if (typeof value !== 'string') return false;
  if (previous.includes(value)) return true;
  return parseCloudFile(value).startsWith('couples/' + coupleId + '/') && mediaCollection(value, coupleId) === collection;
}

function validateItemMedia(collection, coupleId, patch, existing = {}) {
  const previous = mediaReferences(collection, existing);
  const field = { timeline: 'photoUrl', milestone: 'bgImage', photo: 'fileID' }[collection];
  if (field && patch[field] !== undefined && !validMediaReference(patch[field], collection, coupleId, previous)) return false;
  if (collection !== 'timeline') return true;
  if (patch.voiceUrl !== undefined && !validMediaReference(patch.voiceUrl, collection, coupleId, previous)) return false;
  if (patch.voiceDuration !== undefined) {
    if (typeof patch.voiceDuration !== 'number' || !Number.isFinite(patch.voiceDuration) || patch.voiceDuration < 0 || patch.voiceDuration > 600) {
      return false;
    }
    patch.voiceDuration = Math.round(patch.voiceDuration);
  }
  if (patch.voiceName !== undefined) {
    if (typeof patch.voiceName !== 'string') return false;
    patch.voiceName = patch.voiceName.trim().slice(0, 28);
  }
  if (patch.photos === undefined) return true;
  if (!Array.isArray(patch.photos) || patch.photos.length > 9) return false;
  for (const photo of patch.photos) {
    if (!photo || typeof photo !== 'object' || !validMediaReference(photo.url || '', collection, coupleId, previous)) return false;
  }
  patch.photos = patch.photos.map(function (photo) {
    const out = {};
    if (photo.url) out.url = photo.url;
    if (Number.isFinite(photo.x)) out.x = photo.x;
    if (Number.isFinite(photo.y)) out.y = photo.y;
    return out;
  });
  return true;
}

async function referencedMedia(found, ids, openid) {
  const coupleId = found.doc._id;
  const groups = new Map();
  const visible = new Set();
  const blocked = new Set();
  for (const id of ids) {
    const collection = mediaCollection(id, coupleId);
    if (!collection) {
      if (id && (id === found.doc.momoAvatar || id === found.doc.taAvatar)) {
        const path = parseCloudFile(id);
        if (path && !path.startsWith('fonts/') && (!path.startsWith('couples/') || path.startsWith('couples/' + coupleId + '/'))) {
          visible.add(id);
        }
      }
      continue;
    }
    if (!groups.has(collection)) groups.set(collection, new Set());
    groups.get(collection).add(id);
  }
  const now = Date.now();
  await Promise.all(Array.from(groups, async function ([collection, wanted]) {
    if (collection === 'couple') {
      mediaReferences(collection, found.doc).forEach(id => { if (wanted.has(id)) visible.add(id); });
      return;
    }
    if (collection === 'status') {
      const coupleDoc = await openRecord(COUPLE_COL, found.doc);
      mediaReferences('status', coupleDoc).forEach(id => { if (wanted.has(id)) visible.add(id); });
      return;
    }
    const matches = _.in(Array.from(wanted));
    const scope = collection === 'timeline'
      ? _.or([
          { coupleId, photoUrl: matches },
          { coupleId, photos: _.elemMatch({ url: matches }) },
          { coupleId, voiceUrl: matches },
        ])
      : { coupleId, [MEDIA_FIELDS[collection]]: matches };
    for await (const page of matchingPages(collection, scope, MEDIA_PROJECTIONS[collection])) {
      for (const row of page) {
        const readable = collection !== 'timeline' || canReadTimeline(row, openid, found.role, now);
        mediaReferences(collection, row).forEach(function (id) {
          if (wanted.has(id)) (readable ? visible : blocked).add(id);
        });
      }
    }
  }));
  return { visible, blocked };
}

function isValidMediaFile(file) {
  if (!file || file.status !== 0 || typeof file.tempFileURL !== 'string') return false;
  try {
    return new URL(file.tempFileURL).protocol === 'https:';
  } catch (_) {
    return false;
  }
}

async function handleGetMediaUrls(openid, event, onlyAlbum) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');
  const requested = Array.isArray(event && event.fileList) ? event.fileList.slice(0, 50) : [];
  const ids = Array.from(new Set(requested)).filter(id => !onlyAlbum || mediaCollection(id, found.doc._id) === 'photo');
  const { visible, blocked } = await referencedMedia(found, ids, openid);
  const allowed = ids.filter(id => visible.has(id) && !blocked.has(id));
  if (!allowed.length) return { ok: true, fileList: [] };

  const res = await cloud.getTempFileURL({ fileList: allowed.map(fileID => ({ fileID, maxAge: MEDIA_MAX_AGE })) });
  const fileList = (res.fileList || [])
    .filter(file => allowed.includes(file.fileID) && isValidMediaFile(file))
    .map(function (file) {
      const rawAge = Number(file.maxAge);
      const maxAge = Number.isFinite(rawAge) && rawAge > 0 ? Math.min(rawAge, MEDIA_MAX_AGE) : MEDIA_MAX_AGE;
      return {
        fileID: file.fileID,
        status: 0,
        tempFileURL: file.tempFileURL,
        maxAge: maxAge,
      };
    });
  return { ok: true, fileList };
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

const MAX_IMPORT_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_BASE64_LEN = 1200000;
const VISION_TIMEOUT_MS = 45000;
const MAX_SCHEDULE_WEEKS = 24;
const DEFAULT_SCHEDULE_WEEKS = 20;

const SCHEDULE_DAY_MAP = {
  '周一': 0, '星期一': 0, '礼拜一': 0, '一': 0, mon: 0, monday: 0,
  '周二': 1, '星期二': 1, '礼拜二': 1, '二': 1, tue: 1, tues: 1, tuesday: 1,
  '周三': 2, '星期三': 2, '礼拜三': 2, '三': 2, wed: 2, wednesday: 2,
  '周四': 3, '星期四': 3, '礼拜四': 3, '四': 3, thu: 3, thur: 3, thurs: 3, thursday: 3,
  '周五': 4, '星期五': 4, '礼拜五': 4, '五': 4, fri: 4, friday: 4,
  '周六': 5, '星期六': 5, '礼拜六': 5, '六': 5, sat: 5, saturday: 5,
  '周日': 6, '周天': 6, '星期日': 6, '星期天': 6, '礼拜日': 6, '礼拜天': 6, '日': 6, '天': 6, sun: 6, sunday: 6,
};

const SCHEDULE_SYSTEM_PROMPT = [
  '你是大学课表截图识别助手。请仔细查看课表网格（表头星期列与左侧节次行），识别图片中所有课程并返回严格 JSON。',
  '要求：',
  '1. 仅输出 JSON 对象，格式为 {"courses":[{"name":"课程名","room":"教室","day":0,"start":1,"end":2,"weeks":"","note":""}]}，不要输出任何额外解释或 markdown。',
  '2. day 固定为整数：0=周一, 1=周二, 2=周三, 3=周四, 4=周五, 5=周六, 6=周日。请严格对照表头每一列的星期定位（即使周六或中间某天完全没课，也不要把周日的课左移）。',
  '3. start 和 end 为从 1 开始的闭区间节次整数（1..18）；请严格对齐左侧节次编号，跨多行格子写出准确起止节次（如第3-4节则 start:3, end:4）。',
  '4. weeks 填写课程上课周次，如 "1-8周"、"1-16周(单)"、"单周"、"双周"、"3,6,9周"；若每周都有或截图未标注周次，留空 ""（不要把截图顶部的当前周次如“第14周”填进课程 weeks）。',
  '5. 同一格子若包含多门不同周次或不同课程（如 1-8周 / 9-16周 / 单双周），请拆成多条记录并分别填写各自的 weeks。',
  '6. room 只保留教学楼与教室编号（去掉 @ 符号和老师姓名），没有教室或仅见末尾 @ 时留空 ""；name 不要保留末尾 @ 符号；忽略“切回本周”等界面按钮文字；note 可留空 ""。',
].join('\n');

function dedupSortScheduleWeeks(arr) {
  const seen = Object.create(null);
  const out = [];
  for (let i = 0; i < arr.length; i += 1) {
    const w = Number(arr[i]);
    if (!Number.isInteger(w) || w < 1 || w > MAX_SCHEDULE_WEEKS || seen[w]) continue;
    seen[w] = true;
    out.push(w);
  }
  out.sort(function (a, b) {
    return a - b;
  });
  return out;
}

function rangeScheduleWeeks(start, end, parity) {
  const s = Math.max(1, start);
  const e = Math.min(MAX_SCHEDULE_WEEKS, end);
  const out = [];
  for (let w = s; w <= e; w += 1) {
    if (parity === 'odd' && w % 2 === 0) continue;
    if (parity === 'even' && w % 2 === 1) continue;
    out.push(w);
  }
  return out;
}

function parseScheduleWeeksText(text) {
  const raw = String(text === undefined || text === null ? '' : text).trim();
  if (!raw || /^(?:每周|全周|全学期|all)$/i.test(raw)) return [];

  let normalized = raw
    .replace(/[，、；]+/g, ',')
    .replace(/[（【\[]/g, '(')
    .replace(/[）】\]]/g, ')')
    .replace(/[～~—–至到]+/g, '-')
    .replace(/第/g, '')
    .replace(/\s+/g, '');

  if (/^单周?$/.test(normalized)) return rangeScheduleWeeks(1, DEFAULT_SCHEDULE_WEEKS, 'odd');
  if (/^双周?$/.test(normalized)) return rangeScheduleWeeks(1, DEFAULT_SCHEDULE_WEEKS, 'even');

  let defaultParity = '';
  const prefixMatch = /^(单|双)周?(?=\d)/.exec(normalized);
  if (prefixMatch) {
    defaultParity = prefixMatch[1] === '单' ? 'odd' : 'even';
    normalized = normalized.slice(prefixMatch[0].length);
  }

  const segments = normalized.split(',').filter(Boolean);
  let collected = [];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    let parity = defaultParity;
    if (seg.indexOf('单') >= 0) parity = 'odd';
    else if (seg.indexOf('双') >= 0) parity = 'even';

    const cleanSeg = seg.replace(/(?:周次|周|单|双|\(|\))/g, '');
    if (!cleanSeg) continue;

    const rangeMatch = /^(\d+)-(\d+)$/.exec(cleanSeg);
    if (rangeMatch) {
      const a = Number(rangeMatch[1]);
      const b = Number(rangeMatch[2]);
      if (a >= 1 && b >= a && a <= MAX_SCHEDULE_WEEKS) {
        collected = collected.concat(rangeScheduleWeeks(a, b, parity));
      }
      continue;
    }

    if (/^\d+$/.test(cleanSeg)) {
      const single = Number(cleanSeg);
      if (single >= 1 && single <= MAX_SCHEDULE_WEEKS) {
        if (parity === 'odd' && single % 2 === 0) continue;
        if (parity === 'even' && single % 2 === 1) continue;
        collected.push(single);
      }
    }
  }
  return dedupSortScheduleWeeks(collected);
}

function normalizeScheduleWeeks(raw) {
  if (raw === undefined || raw === null || raw === '') return [];
  if (typeof raw === 'string') return parseScheduleWeeksText(raw);
  if (!Array.isArray(raw)) return [];
  return dedupSortScheduleWeeks(raw);
}

function scheduleWeeksOverlap(a, b) {
  const listA = normalizeScheduleWeeks(a);
  const listB = normalizeScheduleWeeks(b);
  if (listA.length === 0 || listB.length === 0) return true;
  const setA = Object.create(null);
  for (let i = 0; i < listA.length; i += 1) setA[listA[i]] = true;
  for (let j = 0; j < listB.length; j += 1) {
    if (setA[listB[j]]) return true;
  }
  return false;
}

function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return 'image/jpeg';
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) {
    return 'image/gif';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return 'image/jpeg';
}

function cleanScheduleText(raw, maxLen) {
  const str = String(raw === undefined || raw === null ? '' : raw)
    .replace(/\s+/g, ' ')
    .trim();
  return maxLen > 0 ? str.slice(0, maxLen) : str;
}

function parseScheduleDayIndex(raw) {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 0 && raw <= 6 ? raw : -1;
  }
  if (typeof raw !== 'string') return -1;
  const text = raw.replace(/\s+/g, '').trim().toLowerCase();
  if (!text) return -1;
  if (/^[0-6]$/.test(text)) return Number(text);
  return Object.prototype.hasOwnProperty.call(SCHEDULE_DAY_MAP, text) ? SCHEDULE_DAY_MAP[text] : -1;
}

function parseSchedulePeriodInt(raw) {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) ? raw : -1;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
  }
  return -1;
}

function isSchedulePayloadCandidate(parsed) {
  if (!parsed || typeof parsed !== 'object') return false;
  if (!Array.isArray(parsed)) return Array.isArray(parsed.courses);
  return parsed.some(function (item) {
    return item && typeof item === 'object' && !Array.isArray(item);
  });
}

function findBalancedScheduleJson(text) {
  let firstFallback = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch !== '{' && ch !== '[') continue;
    const stack = [ch];
    let inStr = false;
    let escaped = false;
    for (let j = i + 1; j < text.length; j += 1) {
      const c = text[j];
      if (inStr) {
        if (escaped) {
          escaped = false;
        } else if (c === '\\') {
          escaped = true;
        } else if (c === '"') {
          inStr = false;
        }
        continue;
      }
      if (c === '"') {
        inStr = true;
        continue;
      }
      if (c === '{' || c === '[') {
        stack.push(c);
      } else if (c === '}' || c === ']') {
        const open = stack[stack.length - 1];
        if ((c === '}' && open === '{') || (c === ']' && open === '[')) {
          stack.pop();
          if (stack.length === 0) {
            try {
              const parsed = JSON.parse(text.slice(i, j + 1));
              if (isSchedulePayloadCandidate(parsed)) return parsed;
              if (firstFallback === null) firstFallback = parsed;
              break;
            } catch (e) {
              break;
            }
          }
        } else {
          break;
        }
      }
    }
  }
  return firstFallback;
}

function parseScheduleJson(rawText) {
  if (rawText !== null && typeof rawText === 'object') return rawText;
  if (typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch (e) {
    /* 继续剥离 markdown 代码围栏 */
  }

  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fence && fence[1]) {
    const inner = fence[1].trim();
    try {
      return JSON.parse(inner);
    } catch (e) {
      const fromFence = findBalancedScheduleJson(inner);
      if (fromFence !== null) return fromFence;
    }
  }

  return findBalancedScheduleJson(trimmed);
}

function sanitizeImportedCourse(raw, options) {
  if (!raw || typeof raw !== 'object') return null;
  const strict = Boolean(options && options.strict);

  const nameRaw = raw.name !== undefined ? raw.name : raw.courseName !== undefined ? raw.courseName : raw.title;
  const roomRaw = raw.room !== undefined ? raw.room : raw.location !== undefined ? raw.location : raw.classroom;
  let cleanName = cleanScheduleText(nameRaw, 0);
  let cleanRoom = cleanScheduleText(roomRaw, 0).replace(/^[@＠]+/, '').replace(/[@＠]+$/, '').trim();
  if (!cleanRoom) {
    const atIdx = cleanName.search(/[@＠]/);
    if (atIdx >= 0) {
      cleanRoom = cleanName.slice(atIdx + 1).replace(/^[@＠]+/, '').replace(/[@＠]+$/, '').trim();
      cleanName = cleanName.slice(0, atIdx).trim();
    }
  }
  cleanName = cleanName.replace(/[@＠]+$/, '').trim();
  const name = cleanScheduleText(cleanName, 20);
  if (!name) return null;

  const room = cleanScheduleText(cleanRoom, 20);

  const day = parseScheduleDayIndex(raw.day !== undefined ? raw.day : raw.weekday);
  if (day < 0) return null;

  const start = parseSchedulePeriodInt(raw.start !== undefined ? raw.start : raw.startPeriod);
  if (start < 1 || start > 18) return null;

  const rawEnd = parseSchedulePeriodInt(raw.end !== undefined ? raw.end : raw.endPeriod);
  let end = start;
  if (strict) {
    if (raw.end !== undefined || raw.endPeriod !== undefined) {
      if (rawEnd < start || rawEnd > 18) return null;
      end = rawEnd;
    }
  } else {
    end = rawEnd >= start && rawEnd <= 18 ? rawEnd : start;
  }

  const weeksSource = raw.weeks !== undefined && raw.weeks !== '' ? raw.weeks : raw.note;
  const weeks = normalizeScheduleWeeks(weeksSource);
  const rawNote = cleanScheduleText(raw.note, 16);
  const note = weeks.length === 0 && rawNote && !/^(?:每周|全周|全学期|all)$/i.test(rawNote) ? rawNote : '';
  const colorRaw = typeof raw.color === 'string' ? raw.color.trim() : '';
  const color = /^[a-z0-9_-]{1,16}$/i.test(colorRaw) ? colorRaw : '';

  return {
    name: name,
    room: room,
    day: day,
    start: start,
    end: end,
    weeks: weeks,
    note: note,
    color: color,
  };
}

function hasSlotOverlap(a, b) {
  const aStart = Number(a && a.start) || 1;
  const aEnd = Number((a && a.end) || aStart) || aStart;
  const bStart = Number(b && b.start) || 1;
  const bEnd = Number((b && b.end) || bStart) || bStart;
  return (
    Number(a && a.day) === Number(b && b.day) &&
    aStart <= bEnd &&
    aEnd >= bStart &&
    scheduleWeeksOverlap(a && a.weeks, b && b.weeks)
  );
}

function createVisionError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function extractTextParts(value) {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value
    .map(function (part) {
      if (typeof part === 'string') return part;
      if (!part || typeof part !== 'object') return '';
      if (typeof part.text === 'string') return part.text;
      if (part.text && typeof part.text.value === 'string') return part.text.value;
      if (typeof part.content === 'string') return part.content;
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

function extractMessageContent(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const choice = Array.isArray(payload.choices) && payload.choices[0];
  const msg = choice && choice.message;
  if (msg) {
    const msgText = extractTextParts(msg.content).trim();
    if (msgText) return msgText;
  }
  if (choice && typeof choice.text === 'string' && choice.text.trim()) {
    return choice.text.trim();
  }
  if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text.trim();
  }
  if (Array.isArray(payload.output)) {
    const outText = payload.output
      .map(function (item) {
        if (!item || typeof item !== 'object') return '';
        return extractTextParts(item.content) || (typeof item.text === 'string' ? item.text : '');
      })
      .filter(Boolean)
      .join('\n')
      .trim();
    if (outText) return outText;
  }
  const cand = Array.isArray(payload.candidates) && payload.candidates[0];
  if (cand && cand.content) {
    const candText = extractTextParts(cand.content.parts).trim();
    if (candText) return candText;
  }
  const topText = extractTextParts(payload.content).trim();
  return topText;
}

function parseVisionSseText(text) {
  if (typeof text !== 'string' || !/^data:\s*/m.test(text)) return null;
  const lines = text.split(/\r?\n/);
  const contentParts = [];
  const refusalParts = [];
  let finishReason = '';
  let sawChunk = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith('data:')) continue;
    const raw = line.slice(5).trim();
    if (!raw || raw === '[DONE]') continue;
    let chunk;
    try {
      chunk = JSON.parse(raw);
    } catch (e) {
      continue;
    }
    sawChunk = true;
    if (chunk && chunk.error) return { error: chunk.error };
    const ch = chunk && Array.isArray(chunk.choices) && chunk.choices[0];
    if (!ch) continue;
    if (ch.finish_reason) finishReason = String(ch.finish_reason);
    const delta = ch.delta || ch.message || {};
    const piece = extractTextParts(delta.content) || (typeof delta.text === 'string' ? delta.text : '');
    if (piece) contentParts.push(piece);
    if (typeof delta.refusal === 'string' && delta.refusal) refusalParts.push(delta.refusal);
  }
  if (!sawChunk) return null;
  return {
    choices: [
      {
        finish_reason: finishReason,
        message: {
          content: contentParts.join(''),
          refusal: refusalParts.join(''),
        },
      },
    ],
  };
}

function hasVisionPayloadContainer(payload) {
  if (!payload || typeof payload !== 'object') return false;
  return Boolean(
    Array.isArray(payload.choices) ||
    Array.isArray(payload.output) ||
    typeof payload.output_text === 'string' ||
    Array.isArray(payload.candidates) ||
    Array.isArray(payload.content)
  );
}

function sanitizeVisionSnippet(raw) {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function extractVisionRemoteError(parsed, rawText, status) {
  if (parsed && typeof parsed === 'object') {
    if (parsed.error) {
      if (typeof parsed.error === 'string') return sanitizeVisionSnippet(parsed.error);
      const errField = parsed.error.message || parsed.error.msg || parsed.error.type || parsed.error.code;
      if (errField) return sanitizeVisionSnippet(errField);
    }
    if (status >= 400 || !hasVisionPayloadContainer(parsed)) {
      const msgField = parsed.msg || parsed.message;
      if (msgField) return sanitizeVisionSnippet(msgField);
    }
  }
  if (status >= 400 || !parsed) {
    return sanitizeVisionSnippet(rawText);
  }
  return '';
}

function classifyVisionRemoteError(status, remoteMsg) {
  if (status === 401 || /invalid.*api.?key|incorrect.*api.?key|unauthorized/i.test(remoteMsg)) {
    return createVisionError('AI_AUTH_ERROR', 'API Key 无效，请检查 DEEPSEEK_API_KEY');
  }
  if (status === 402 || /insufficient.*balance|quota|credit/i.test(remoteMsg)) {
    return createVisionError('AI_QUOTA_ERROR', 'DeepSeek 账户余额不足');
  }
  if (status === 429 || /rate.?limit|too many requests/i.test(remoteMsg)) {
    return createVisionError('AI_RATE_LIMIT', '请求过于频繁，请稍后再试');
  }
  if ((status === 400 || status === 0) && /image|vision|multimodal|model/i.test(remoteMsg)) {
    return createVisionError('AI_MODEL_ERROR', '当前模型不支持识图，请确认 DEEPSEEK_MODEL 为 deepseek-flash');
  }
  return createVisionError(
    'AI_ERROR',
    remoteMsg
      ? '识图请求失败：' + remoteMsg
      : status >= 200 && status < 300
        ? '识图服务返回异常格式，请检查接口配置'
        : '识图服务返回异常（' + status + '）'
  );
}

function buildVisionRequestConfig(options, flags) {
  const baseUrl = String((options && options.baseUrl) || 'https://api.deepseek.com').trim().replace(/\/+$/, '');
  const endpointStr = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : baseUrl + '/chat/completions';
  const model = String((options && options.model) || 'deepseek-flash').trim() || 'deepseek-flash';
  const maxPeriods = Number(options && options.maxPeriods);
  const hint = Number.isInteger(maxPeriods) && maxPeriods > 0 && maxPeriods <= 18
    ? '（当前课表作息共有 ' + maxPeriods + ' 节，请核对起止节次范围）'
    : '';

  const isDeepSeek = /^deepseek/i.test(model) || /deepseek\.com/i.test(baseUrl);
  const supportsLargeOutput = /^deepseek-(?:flash|v4|reasoner)|gemini|thinking|reasoner|r1/i.test(model);
  const maxTokens = (flags && flags.maxTokens) || (supportsLargeOutput ? 16384 : 8192);
  const imageUrl = flags && flags.omitDetail
    ? { url: options.dataUrl }
    : { url: options.dataUrl, detail: 'high' };

  const body = {
    model: model,
    temperature: 0.1,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: SCHEDULE_SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: '请识别这张课表截图中的所有课程' + hint + '，按要求输出 JSON。' },
          { type: 'image_url', image_url: imageUrl },
        ],
      },
    ],
  };

  // deepseek-flash 默认开启高强度思考并与 content 共用 max_tokens，关闭思考避免耗尽预算返回空正文
  if (isDeepSeek && !/reasoner|r1/i.test(model) && !(flags && flags.omitThinking)) {
    body.thinking = { type: 'disabled' };
  }

  return {
    endpoint: new URL(endpointStr),
    maxTokens: maxTokens,
    reqBody: JSON.stringify(body),
  };
}

function postVisionJson(endpoint, apiKey, reqBody, timeoutMs) {
  const transport = endpoint.protocol === 'http:' ? http : https;
  return new Promise(function (resolve, reject) {
    let settled = false;
    function finish(err, val) {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    }

    const req = transport.request(
      {
        protocol: endpoint.protocol,
        hostname: endpoint.hostname,
        port: endpoint.port || (endpoint.protocol === 'http:' ? 80 : 443),
        path: endpoint.pathname + endpoint.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + apiKey,
          'Content-Length': Buffer.byteLength(reqBody),
        },
      },
      function (res) {
        const chunks = [];
        let totalBytes = 0;
        res.on('data', function (chunk) {
          totalBytes += chunk.length;
          if (totalBytes > 2 * 1024 * 1024) {
            req.destroy(createVisionError('AI_ERROR', '识图响应过大'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', function (err) {
          finish(createVisionError('AI_NETWORK_ERROR', '识图响应读取失败：' + String((err && err.message) || '网络异常')));
        });
        res.on('end', function () {
          finish(null, {
            status: res.statusCode || 0,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );

    req.setTimeout(timeoutMs, function () {
      req.destroy(createVisionError('AI_TIMEOUT', '识图超时，请重试'));
    });

    req.on('error', function (err) {
      if (err && err.code && /^AI_/.test(err.code)) {
        return finish(err);
      }
      finish(createVisionError('AI_NETWORK_ERROR', '识图服务连接失败：' + String((err && err.message) || '网络异常')));
    });

    req.write(reqBody);
    req.end();
  });
}

async function defaultVisionRequest(options) {
  const deadline = Date.now() + VISION_TIMEOUT_MS;
  const flags = { omitThinking: false, omitDetail: false, maxTokens: 0 };
  let retriedTruncation = false;
  let retriedMaxTokens = false;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw createVisionError('AI_TIMEOUT', '识图超时，请重试');
    }

    const cfg = buildVisionRequestConfig(options, flags);
    const res = await postVisionJson(cfg.endpoint, options.apiKey, cfg.reqBody, Math.max(1000, remainingMs));
    const status = res.status;
    let parsed = null;
    try {
      parsed = JSON.parse(res.text);
    } catch (e) {
      parsed = parseVisionSseText(res.text);
    }

    const remoteMsg = extractVisionRemoteError(parsed, res.text, status);
    if (status === 400 && remoteMsg && deadline - Date.now() >= 2000) {
      if (!flags.omitThinking && /\bthinking\b|extra_body|reasoning_effort/i.test(remoteMsg)) {
        flags.omitThinking = true;
        continue;
      }
      if (!flags.omitDetail && /\bdetail\b/i.test(remoteMsg)) {
        flags.omitDetail = true;
        continue;
      }
      if (!retriedMaxTokens && !retriedTruncation && cfg.maxTokens > 4096 && /\bmax_tokens\b|\bmax_output_tokens\b/i.test(remoteMsg)) {
        flags.maxTokens = 4096;
        retriedMaxTokens = true;
        continue;
      }
    }

    if (status === 401 || status === 402 || status === 429 || status < 200 || status >= 300) {
      throw classifyVisionRemoteError(status, remoteMsg);
    }
    if (!parsed) {
      throw createVisionError(
        'AI_ERROR',
        remoteMsg ? '识图服务返回非 JSON 响应：' + remoteMsg : '识图服务返回异常格式，请检查接口地址'
      );
    }
    if (parsed.error || (!hasVisionPayloadContainer(parsed) && remoteMsg)) {
      throw classifyVisionRemoteError(0, remoteMsg);
    }

    const choice = Array.isArray(parsed.choices) && parsed.choices[0];
    const msg = choice && choice.message;
    const finishReason = String(
      (choice && choice.finish_reason) ||
      (Array.isArray(parsed.candidates) && parsed.candidates[0] && parsed.candidates[0].finishReason) ||
      (parsed.incomplete_details && parsed.incomplete_details.reason) ||
      ''
    ).toLowerCase();
    const refusal = sanitizeVisionSnippet(msg && msg.refusal);

    if (refusal) {
      throw createVisionError('AI_ERROR', '识图未返回课表：' + refusal);
    }
    if (finishReason === 'content_filter' || finishReason === 'safety') {
      throw createVisionError('AI_ERROR', '识图内容被安全策略拦截，请更换截图重试');
    }
    const content = extractMessageContent(parsed);
    if (finishReason === 'length' || finishReason === 'max_output_tokens') {
      if (!retriedTruncation && !retriedMaxTokens && deadline - Date.now() >= 5000) {
        flags.maxTokens = Math.max(cfg.maxTokens * 2, 32768);
        retriedTruncation = true;
        continue;
      }
      throw createVisionError('PARSE_FAILED', content
        ? '课表识别结果未完整返回，请裁剪截图后重试'
        : '识图思考内容过长导致输出为空，请重试');
    }
    if (content) return content;
    throw createVisionError('PARSE_FAILED', '识图返回内容为空，请重试');
  }

  throw createVisionError('PARSE_FAILED', '识图返回内容为空，请重试');
}

let visionRequester = defaultVisionRequest;
exports._setVisionRequester = function (fn) {
  visionRequester = typeof fn === 'function' ? fn : defaultVisionRequest;
};

async function handleParseSchedule(openid, event) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  let tempFileID = '';
  if (typeof (event && event.fileID) === 'string' && event.fileID) {
    const rel = parseCloudFile(event.fileID);
    const expectedPrefix = 'couples/' + found.doc._id + '/schedule-import/';
    if (!rel || rel.indexOf(expectedPrefix) !== 0 || !/^[a-z0-9._-]+$/i.test(rel.slice(expectedPrefix.length))) {
      return errRes('FORBIDDEN', '无权访问该截图文件');
    }
    tempFileID = event.fileID;
  }

  let dataUrl = '';
  try {
    const apiKey = String(process.env.DEEPSEEK_API_KEY || '').trim();
    if (!apiKey) {
      return errRes('AI_NOT_CONFIGURED', '未配置 DEEPSEEK_API_KEY，请在云函数环境变量中设置后再试');
    }

    const baseUrl = String(process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').trim() || 'https://api.deepseek.com';
    const model = String(process.env.DEEPSEEK_MODEL || 'deepseek-flash').trim() || 'deepseek-flash';
    const maxPeriods = Number(event && event.maxPeriods) || 0;

    if (tempFileID) {
      const dl = await cloud.downloadFile({ fileID: tempFileID });
      const rawContent = dl && dl.fileContent;
      const buf = Buffer.isBuffer(rawContent)
        ? rawContent
        : rawContent instanceof ArrayBuffer || ArrayBuffer.isView(rawContent)
          ? Buffer.from(rawContent)
          : typeof rawContent === 'string'
            ? Buffer.from(rawContent, 'binary')
            : null;
      if (!buf || buf.length === 0) {
        return errRes('INVALID_ARGS', '截图文件为空，请重新选择');
      }
      if (buf.length > MAX_IMPORT_IMAGE_BYTES) {
        return errRes('IMAGE_TOO_LARGE', '截图不能超过 5MB，请裁剪或压缩后重试');
      }
      dataUrl = 'data:' + detectImageMime(buf) + ';base64,' + buf.toString('base64');
    } else if (typeof (event && event.imageBase64) === 'string' && event.imageBase64.trim()) {
      const rawB64 = event.imageBase64.trim();
      if (rawB64.length > MAX_IMPORT_BASE64_LEN) {
        return errRes('IMAGE_TOO_LARGE', '截图过大，请裁剪或压缩后重试');
      }
      const dataUriMatch = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(rawB64);
      const cleanB64 = dataUriMatch ? dataUriMatch[1] : /^[A-Za-z0-9+/=\r\n]+$/.test(rawB64) ? rawB64 : '';
      if (!cleanB64) {
        return errRes('INVALID_ARGS', '图片格式无效');
      }
      const buf = Buffer.from(cleanB64.replace(/\s+/g, ''), 'base64');
      if (!buf || buf.length === 0) {
        return errRes('INVALID_ARGS', '图片内容为空');
      }
      if (buf.length > MAX_IMPORT_IMAGE_BYTES) {
        return errRes('IMAGE_TOO_LARGE', '截图不能超过 5MB');
      }
      dataUrl = 'data:' + detectImageMime(buf) + ';base64,' + buf.toString('base64');
    } else {
      return errRes('INVALID_ARGS', '请上传课表截图');
    }

    let rawContent;
    try {
      rawContent = await visionRequester({
        apiKey: apiKey,
        baseUrl: baseUrl,
        model: model,
        dataUrl: dataUrl,
        maxPeriods: maxPeriods,
      });
    } catch (err) {
      if (err && err.code) {
        return errRes(err.code, String(err.message || '识图失败'));
      }
      throw err;
    }

    const parsed = parseScheduleJson(rawContent);
    if (parsed === null) {
      return errRes('PARSE_FAILED', '未能解析出课表格式，请换一张清晰截图重试');
    }

    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && Array.isArray(parsed.courses)
        ? parsed.courses
        : [];
    const seen = Object.create(null);
    const courses = [];
    for (let i = 0; i < rawList.length; i += 1) {
      const item = sanitizeImportedCourse(rawList[i], { strict: false });
      if (!item) continue;
      const key = [item.day, item.start, item.end, item.name, item.room, item.weeks.join(',')].join('|');
      if (seen[key]) continue;
      seen[key] = true;
      courses.push({
        name: item.name,
        room: item.room,
        day: item.day,
        start: item.start,
        end: item.end,
        weeks: item.weeks,
        note: item.note,
      });
    }

    courses.sort(function (a, b) {
      if (a.day !== b.day) return a.day - b.day;
      if (a.start !== b.start) return a.start - b.start;
      if (a.end !== b.end) return a.end - b.end;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });

    return {
      ok: true,
      courses: courses,
      model: model,
    };
  } finally {
    if (tempFileID) {
      await cloud.deleteFile({ fileList: [tempFileID] }).catch(function () {});
    }
  }
}

async function handleImportCourses(openid, event) {
  const found = await findSpaceByOpenid(openid);
  if (!found) return errRes('NOT_PAIRED', '尚未配对');

  const mode = event && event.mode === 'append' ? 'append' : event && event.mode === 'replace' ? 'replace' : '';
  if (!mode) return errRes('INVALID_ARGS', '导入模式无效');

  const rawCourses = event && event.courses;
  if (!Array.isArray(rawCourses) || rawCourses.length === 0 || rawCourses.length > 100) {
    return errRes('INVALID_ARGS', '导入课程数量需在 1 到 100 之间');
  }

  const cleanList = [];
  for (let i = 0; i < rawCourses.length; i += 1) {
    const item = sanitizeImportedCourse(rawCourses[i], { strict: true });
    if (!item) {
      return errRes('INVALID_ARGS', '第 ' + (i + 1) + ' 门课程信息无效');
    }
    cleanList.push(item);
  }

  for (let i = 0; i < cleanList.length; i += 1) {
    for (let j = i + 1; j < cleanList.length; j += 1) {
      if (hasSlotOverlap(cleanList[i], cleanList[j])) {
        return errRes('COURSE_CONFLICT', '导入课程中存在节次重叠：' + cleanList[i].name + ' 与 ' + cleanList[j].name);
      }
    }
  }

  const coupleId = found.doc._id;
  const existing = await fetchCollectionByCouple('course', coupleId);
  const myCourses = existing.filter(function (item) {
    return ownsRecord('course', item, openid, found.role);
  });

  if (mode === 'append') {
    for (let i = 0; i < cleanList.length; i += 1) {
      for (let j = 0; j < myCourses.length; j += 1) {
        if (hasSlotOverlap(cleanList[i], myCourses[j])) {
          return errRes('COURSE_CONFLICT', '「' + cleanList[i].name + '」与已有课程「' + (myCourses[j].name || '') + '」节次重叠');
        }
      }
    }
  }

  const storageWho = toStorageWho('momo', found.role);
  const now = Date.now();
  const insertedIds = [];
  const insertedDocs = [];

  try {
    for (let i = 0; i < cleanList.length; i += 1) {
      const c = cleanList[i];
      const payload = {
        coupleId: coupleId,
        _creatorOpenid: openid,
        who: storageWho,
        name: c.name,
        room: c.room,
        day: c.day,
        start: c.start,
        end: c.end,
        weeks: c.weeks,
        color: c.color,
        _createdAt: now + i,
      };
      const added = await db.collection('course').add({ data: payload });
      const doc = Object.assign({ _id: added._id }, payload);
      insertedIds.push(added._id);
      insertedDocs.push(doc);
    }
  } catch (error) {
    for (let i = 0; i < insertedIds.length; i += 1) {
      await db.collection('course').doc(insertedIds[i]).remove().catch(function () {});
    }
    throw error;
  }

  let removedCount = 0;
  if (mode === 'replace') {
    for (let i = 0; i < myCourses.length; i += 1) {
      const oldId = myCourses[i] && myCourses[i]._id;
      if (!oldId) continue;
      await db.collection('course').doc(oldId).remove();
      removedCount += 1;
    }
  }

  return {
    ok: true,
    importedCount: insertedDocs.length,
    removedCount: removedCount,
    items: insertedDocs.map(function (doc) {
      return translateItem(doc, found.role, found.doc);
    }),
  };
}

exports.main = async function (event) {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) return errRes('NO_OPENID', '无法获取用户身份');

  const action = event && typeof event.action === 'string' ? event.action : 'getSession';
  try {
    switch (action) {
      case 'getSession':
      case 'loadProfile': {
        const found = await findSpaceByOpenid(openid);
        if (action === 'loadProfile' && !found) {
          return errRes('NOT_PAIRED', '尚未配对');
        }
        return await buildSession(found);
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
      case 'mutatePromise':
        return await handleMutatePromise(openid, event);
      case 'mutateLedger':
        return await handleMutateLedger(openid, event);
      case 'addItem':
        return await handleAddItem(openid, event);
      case 'updateItem':
        return await handleUpdateItem(openid, event);
      case 'removeItem':
        return await handleRemoveItem(openid, event);
      case 'parseSchedule':
        return await handleParseSchedule(openid, event);
      case 'importCourses':
        return await handleImportCourses(openid, event);
      case 'deleteFiles':
        return await handleDeleteFiles(openid, event);
      case 'getAlbumPhotoUrls':
        return await handleGetMediaUrls(openid, event, true);
      case 'getMediaUrls':
        return await handleGetMediaUrls(openid, event);
      case 'getFontUrls':
        return await handleGetFontUrls(event);
      default:
        return errRes('UNKNOWN_ACTION', '未知操作');
    }
  } catch (error) {
    const code = error && error.code;
    const messages = {
      STORAGE_KEY_UNAVAILABLE: '服务端加密密钥暂不可用，请稍后重试',
      STORAGE_DECRYPT_FAILED: '内容解密失败，请稍后重试或联系管理员',
      STORAGE_SCHEMA_UNSUPPORTED: '此数据类型尚未配置服务端加密',
      LEGACY_ENCRYPTED_SPACE: '此空间需要通过旧版本恢复，请联系管理员',
    };
    const known = Object.prototype.hasOwnProperty.call(messages, code);
    // SDK errors can contain request data or signed URLs. Keep only the stable category.
    console.error('[coupleSync]', known ? code : 'SERVER_ERROR');
    return known ? errRes(code, messages[code]) : errRes('SERVER_ERROR', '服务异常，请稍后重试');
  }
};

// Management-only entry point. This is not an action exposed by main.
exports.migrateStoragePage = function (collection, after) {
  return migratePage(db, collection, after);
};
