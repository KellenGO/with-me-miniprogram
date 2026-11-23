const { createHash, randomBytes, timingSafeEqual } = require('crypto');

const TEST_APP_ID = 'wx5be5abfcd75b08b5';
const TEST_COLLECTION = 'withme_e2ee_test';
const ROOM_ID = 'room-v1';
const VERSION = 1;
const MAX_CONTENT_CIPHERTEXT = 64 * 1024;

function fail(message) {
  return { ok: false, message: message };
}

function roleOf(room, openid) {
  if (!room) return '';
  if (room.slotA === openid) return 'A';
  if (room.slotB === openid) return 'B';
  return '';
}

function session(room, openid) {
  const role = roleOf(room, openid);
  return {
    ok: true,
    paired: Boolean(role),
    partnerJoined: Boolean(role && room.slotB),
    coupleId: role ? room.scopeId : '',
    inviteCode: role ? room.inviteCode : '',
    role: role,
  };
}

function hasFields(value, names) {
  return value && typeof value === 'object' && Object.keys(value).length === names.length &&
    names.every(function (name) { return Object.prototype.hasOwnProperty.call(value, name); });
}

function base64Length(value, max) {
  if (typeof value !== 'string' || value.length > max) return 0;
  const bytes = Buffer.from(value, 'base64');
  return bytes.toString('base64') === value ? bytes.length : 0;
}

function validCiphertext(encrypted, max) {
  return hasFields(encrypted, ['version', 'nonce', 'ciphertext']) && encrypted.version === VERSION &&
    base64Length(encrypted.nonce, 32) === 24 && base64Length(encrypted.ciphertext, max) > 16;
}

function createHandler(db, getContext, accessHash) {
  if (typeof accessHash !== 'string' || !/^[0-9a-f]{64}$/.test(accessHash)) {
    throw new Error('Testing access hash is missing or invalid');
  }
  const expectedHash = Buffer.from(accessHash, 'hex');
  const records = db.collection(TEST_COLLECTION);

  function canUseTest(code) {
    return typeof code === 'string' && /^[0-9a-f]{64}$/.test(code) &&
      timingSafeEqual(createHash('sha256').update(code).digest(), expectedHash);
  }

  async function readRoom() {
    const res = await records.where({ _id: ROOM_ID }).limit(1).get();
    return res.data[0] || null;
  }

  async function createSpace(room, openid) {
    if (!room) {
      const newRoom = {
        _id: ROOM_ID,
        scopeId: randomBytes(16).toString('hex'),
        slotA: openid,
        slotB: '',
        inviteCode: randomBytes(5).toString('hex').toUpperCase(),
        publicA: '',
        publicB: '',
      };
      try {
        await records.add({ data: newRoom });
        room = newRoom;
      } catch (error) {
        // 另一台设备可能已经创建了同一个测试空间。
        room = await readRoom();
        if (!room) throw error;
      }
    }
    return roleOf(room, openid) ? session(room, openid) : fail('测试空间已创建，请输入匹配码');
  }

  async function joinSpace(room, openid, code) {
    if (!room || typeof code !== 'string' || code.trim().toUpperCase() !== room.inviteCode) {
      return fail('测试空间匹配码无效');
    }
    if (roleOf(room, openid)) return session(room, openid);
    if (room.slotB) return fail('测试空间已满');
    await records.where({ _id: ROOM_ID, slotB: '' }).update({ data: { slotB: openid } });
    const updated = await readRoom();
    return roleOf(updated, openid) ? session(updated, openid) : fail('测试空间已满');
  }

  async function addRecord(room, role, data) {
    if (hasFields(data, ['keyOffer'])) {
      const offer = data.keyOffer;
      if (!hasFields(offer, ['version', 'publicKey']) || offer.version !== VERSION || base64Length(offer.publicKey, 44) !== 32) {
        return fail('设备公钥格式无效');
      }
      const field = 'public' + role;
      const stored = room[field];
      if (stored === offer.publicKey) return { ok: true };
      if (stored) return fail('此成员已登记设备');
      const res = await records.where({ _id: ROOM_ID, [field]: '' }).update({ data: { [field]: offer.publicKey } });
      if (res.stats.updated === 1) return { ok: true };
      const updated = await readRoom();
      return updated && updated[field] === offer.publicKey ? { ok: true } : fail('此成员已登记设备');
    }

    const encrypted = data && data.encrypted;
    if (!hasFields(data, ['encrypted']) || !validCiphertext(encrypted, 8192)) {
      return fail('测试留言必须使用密文格式');
    }
    if (!room.publicA || !room.publicB) return fail('请先登记双方设备');
    const row = { kind: 'message', role: role, encrypted: encrypted, createdAt: Date.now() };
    const res = await records.add({ data: row });
    return { ok: true, item: { _id: res._id, encrypted: encrypted } };
  }

  async function listRecords(room, role) {
    const res = await records.where({ kind: 'message' }).orderBy('createdAt', 'desc').limit(100).get();
    const list = res.data.map(function (row) {
      return { _id: row._id, encrypted: row.encrypted };
    });
    ['A', 'B'].forEach(function (deviceRole) {
      const publicKey = room['public' + deviceRole];
      if (publicKey) list.push({ from: deviceRole === role ? 'momo' : 'ta', keyOffer: { version: VERSION, publicKey: publicKey } });
    });
    return { ok: true, list: list };
  }

  function contentResult(id, row) {
    return { _id: id, encrypted: row.encrypted, role: row.role, audience: row.audience, availableAt: row.availableAt };
  }

  async function addContent(room, role, data) {
    if (!hasFields(data, ['encrypted', 'audience', 'availableAt']) || !validCiphertext(data.encrypted, MAX_CONTENT_CIPHERTEXT) ||
        !['both', 'self'].includes(data.audience) || !Number.isSafeInteger(data.availableAt) || data.availableAt < 0 ||
        (data.audience === 'self' && data.availableAt !== 0)) {
      return fail('测试内容必须使用有效密文和可见性设置');
    }
    if (!room.publicA || !room.publicB) return fail('请先登记双方设备');
    const row = {
      kind: 'content', role, encrypted: data.encrypted, audience: data.audience,
      availableAt: data.availableAt, createdAt: Date.now(),
    };
    const res = await records.add({ data: row });
    return { ok: true, item: contentResult(res._id, row) };
  }

  async function listContents(role) {
    const peer = role === 'A' ? 'B' : 'A';
    const [own, shared] = await Promise.all([
      records.where({ kind: 'content', role }).orderBy('createdAt', 'desc').limit(100).get(),
      records.where({ kind: 'content', role: peer, audience: 'both', availableAt: db.command.lte(Date.now()) })
        .orderBy('createdAt', 'desc').limit(100).get(),
    ]);
    const list = own.data.concat(shared.data).sort((left, right) => right.createdAt - left.createdAt)
      .map(row => contentResult(row._id, row));
    return { ok: true, list: list };
  }

  async function listPrivateContents(role) {
    const result = await records.where({ kind: 'content', role, audience: 'self' })
      .orderBy('createdAt', 'desc').limit(1).get();
    return { ok: true, list: result.data.map(row => contentResult(row._id, row)) };
  }

  return async function (event) {
    const { APPID, OPENID } = getContext();
    if (APPID !== TEST_APP_ID || !OPENID || !event || !canUseTest(event.accessCode)) {
      return fail('测试通行码无效或没有测试权限');
    }
    try {
      const room = await readRoom();
      if (event.action === 'getSession') return session(room, OPENID);
      if (event.action === 'createSpace') return await createSpace(room, OPENID);
      if (event.action === 'joinSpace') return await joinSpace(room, OPENID, event.inviteCode);
      const role = roleOf(room, OPENID);
      if (!role || !room.slotB) return fail('请先完成测试配对');
      if (event.collection === 'message') {
        if (event.action === 'fetchAll') return await listRecords(room, role);
        if (event.action === 'addItem') return await addRecord(room, role, event.data);
      } else if (event.collection === 'content') {
        if (event.action === 'fetchAll') {
          return event.audience === 'self' ? await listPrivateContents(role) : await listContents(role);
        }
        if (event.action === 'addItem') return await addContent(room, role, event.data);
      } else {
        return fail('无效的测试集合');
      }
      return fail('不支持的测试操作');
    } catch (error) {
      return fail('测试数据库请求失败');
    }
  };
}

module.exports = { createHandler: createHandler };
