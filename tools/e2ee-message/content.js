const CONTENT_TYPES = ['timeline', 'footprint', 'milestone', 'album', 'photo', 'course', 'schedule', 'profile', 'status'];
const MAX_CONTENT_CIPHERTEXT = 64 * 1024;
const PRIVATE_RECOVERY_PREFIX = 'withme-private-v1:';

function makeContent(scope, role, type, data, audience = 'both', availableAt = 0) {
  if (!CONTENT_TYPES.includes(type) || !data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('测试内容格式无效');
  }
  if (!['self', 'both'].includes(audience) || !Number.isSafeInteger(availableAt) || availableAt < 0 ||
      (audience === 'self' && availableAt !== 0)) {
    throw new Error('可见性或公开时间无效');
  }
  return { scope, role, type, data, audience, availableAt };
}

function readContent(value, scope) {
  if (!value || value.scope !== scope || !['A', 'B'].includes(value.role)) {
    throw new Error('加密内容不属于此空间');
  }
  return makeContent(scope, value.role, value.type, value.data, value.audience, value.availableAt);
}

function createContentClient(api, codec, call, scopeFor, loadKey) {
  function contentScope(session) {
    if (!session || !session.partnerJoined || !loadKey(session)) throw new Error('请先核对测试设备');
    return scopeFor(session);
  }

  function ownerStorageKey(scope, role) {
    return scope + ':content-owner:' + role;
  }

  function openRow(row, scope, key) {
    const value = readContent(codec.openObject(row.encrypted, key, MAX_CONTENT_CIPHERTEXT), scope);
    if (value.role !== row.role || value.audience !== row.audience || value.availableAt !== row.availableAt) {
      throw new Error('加密内容的可见性校验失败');
    }
    return value;
  }

  async function sendContent(session, type, data, options = {}) {
    const scope = contentScope(session);
    const value = makeContent(scope, session.role, type, data, options.audience, options.availableAt);
    let key = loadKey(session);
    if (value.audience === 'self') {
      const storageKey = ownerStorageKey(scope, session.role);
      key = api.getStorageSync(storageKey);
      if (!key) {
        const generated = await codec.newKey();
        key = api.getStorageSync(storageKey) || generated;
        api.setStorageSync(storageKey, key);
      }
    }
    const encrypted = await codec.sealObject(value, key, MAX_CONTENT_CIPHERTEXT);
    const result = await call('addItem', {
      collection: 'content',
      data: { encrypted, audience: value.audience, availableAt: value.availableAt },
    });
    return result.item;
  }

  async function readContents(session) {
    const scope = contentScope(session);
    const sharedKey = codec.keyBytes(loadKey(session));
    const ownerKey = api.getStorageSync(ownerStorageKey(scope, session.role));
    const result = await call('fetchAll', { collection: 'content' });
    return (result.list || []).filter(function (row) {
      return row.role === session.role || (row.audience === 'both' && row.availableAt <= Date.now());
    }).map(function (row) {
      try {
        const key = row.audience === 'self' ? codec.keyBytes(ownerKey) : sharedKey;
        const value = openRow(row, scope, key);
        return { id: row._id, mine: value.role === session.role, type: value.type, data: value.data };
      } catch (error) {
        return { id: row._id, unreadable: true };
      }
    });
  }

  function privateRecoveryCode(session) {
    const scope = contentScope(session);
    const key = api.getStorageSync(ownerStorageKey(scope, session.role));
    if (!key) return '';
    codec.keyBytes(key);
    return PRIVATE_RECOVERY_PREFIX + key;
  }

  async function recoverPrivateKey(session, input) {
    const scope = contentScope(session);
    const storageKey = ownerStorageKey(scope, session.role);
    const recoveryCode = typeof input === 'string' ? input.trim() : '';
    if (!recoveryCode.startsWith(PRIVATE_RECOVERY_PREFIX)) throw new Error('请输入私密内容恢复码');
    const key = recoveryCode.slice(PRIVATE_RECOVERY_PREFIX.length);
    const keyBytes = codec.keyBytes(key);
    const current = api.getStorageSync(storageKey);
    if (current === key) return;
    if (current) throw new Error('本机已有私密内容密钥');

    const result = await call('fetchAll', { collection: 'content', audience: 'self' });
    const verified = (result.list || []).some(function (row) {
      if (row.role !== session.role || row.audience !== 'self') return false;
      try {
        openRow(row, scope, keyBytes);
        return true;
      } catch (error) {
        return false;
      }
    });
    if (!verified) throw new Error('恢复码无法解密此空间的私密内容');
    const latest = api.getStorageSync(storageKey);
    if (latest && latest !== key) throw new Error('本机已有私密内容密钥');
    api.setStorageSync(storageKey, key);
  }

  return { sendContent, readContents, privateRecoveryCode, recoverPrivateKey };
}

module.exports = { createContentClient, makeContent, readContent };
