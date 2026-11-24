const crypto = require('crypto');
const keys = require('./storage-key.js');

const PREFIX = '~withme:';
const COMMON = ['_id', '_openid', '_creatorOpenid', 'coupleId', '_createdAt', '_updatedAt', '_storageRevision'];
// Only fields used by storage queries, access checks, file references or business ordering stay readable.
const METADATA = Object.fromEntries(Object.entries({
  couple: ['slotAOpenid', 'slotBOpenid', 'inviteCode', 'scheduleMomo', 'scheduleTa', 'termStartMomo', 'termStartTa',
    'momoAvatar', 'taAvatar', 'encryptionGeneration', 'encryptionMembershipNonce'],
  timeline: ['who', 'visibility', 'visibleAt', 'date', 'kind', 'pinnedAt', 'footprintRequest', 'footprintRevision', 'photoUrl', 'photos'],
  milestone: ['date', 'pinnedAt', 'bgImage'],
  photo: ['fileID', 'albumId', 'date', 'who'],
  album: [],
  message: ['who', 'from', 'at'],
  promise: ['who', 'createdDate', 'pinnedAt', 'agreedA', 'agreedB', 'done', 'doneDate', 'donePhoto'],
  ledger: ['kind', 'who', 'private', 'categoryId', 'date', 'monthKey'],
}).map(([name, fields]) => [name, new Set(COMMON.concat(fields))]));

function protectedFields(collection, record) {
  if (collection === 'course') return [];
  if (!Object.prototype.hasOwnProperty.call(METADATA, collection)) {
    throw Object.assign(new Error('没有为此数据类型配置服务端加密'), { code: 'STORAGE_SCHEMA_UNSUPPORTED' });
  }
  return Object.keys(record).filter(field => !METADATA[collection].has(field) && record[field] !== undefined);
}

function sealable(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

function associatedData(collection, record, field) {
  return Buffer.from(JSON.stringify(['withme/storage/gcm1', collection, record.coupleId || record._id, record._id, field]));
}

function corruptRecord() {
  return Object.assign(new Error('内容解密失败，请稍后重试或联系管理员'), { code: 'STORAGE_DECRYPT_FAILED' });
}

async function sealPatch(collection, record, patch) {
  const fields = protectedFields(collection, patch);
  if (collection === 'course') return patch;
  const output = Object.assign({}, patch, { _storageRevision: crypto.randomBytes(16).toString('hex') });
  if (!fields.length) return output;
  const version = keys.writeVersion();
  const key = await keys.getKey(version);
  for (const field of fields) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(associatedData(collection, record, field));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(patch[field]), 'utf8'), cipher.final()]);
    output[field] = PREFIX + ['gcm1', version, iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join(':');
  }
  return output;
}

async function openRecord(collection, record) {
  const fields = protectedFields(collection, record).filter(field => sealable(record[field]));
  const decoded = Object.assign({}, record);
  delete decoded._storageRevision;
  await Promise.all(fields.map(async function (field) {
    const parts = record[field].slice(PREFIX.length).split(':');
    const [format, version, nonce, tag, ciphertext] = parts;
    if (parts.length !== 5 || format !== 'gcm1' || !/^[a-zA-Z0-9_.-]{1,64}$/.test(version)) throw corruptRecord();
    const key = await keys.getKey(version);
    try {
      const iv = Buffer.from(nonce, 'base64');
      const authTag = Buffer.from(tag, 'base64');
      const data = Buffer.from(ciphertext, 'base64');
      if (iv.length !== 12 || authTag.length !== 16 || iv.toString('base64') !== nonce ||
          authTag.toString('base64') !== tag || data.toString('base64') !== ciphertext) throw corruptRecord();
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(associatedData(collection, record, field));
      decipher.setAuthTag(authTag);
      decoded[field] = JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8'));
    } catch (_) { throw corruptRecord(); }
  }));
  return decoded;
}

async function migratePage(db, collection, after = '') {
  if (!Object.prototype.hasOwnProperty.call(METADATA, collection) || typeof after !== 'string') throw new Error('无效迁移参数');
  const { data: oldSpaces } = await db.collection('couple').where({ encryptionGeneration: db.command.exists(true) }).limit(1).get();
  if (oldSpaces.length) throw Object.assign(new Error('发现需要核对的旧加密空间标记'), { code: 'LEGACY_ENCRYPTED_SPACE' });
  const pageSize = 50;
  const cursor = after ? { _id: db.command.gt(after) } : {};
  const { data: page } = await db.collection(collection).where(cursor).orderBy('_id', 'asc').limit(pageSize).get();
  let migrated = 0;
  for (const { _id } of page) {
    const changed = await db.runTransaction(async function (tx) {
      const target = tx.collection(collection).doc(_id);
      const { data: current } = await target.get();
      if (!current) return false;
      if (current.encryptionGeneration) throw Object.assign(new Error('发现需要单独迁移的旧加密空间'), { code: 'LEGACY_ENCRYPTED_SPACE' });
      const plain = Object.fromEntries(protectedFields(collection, current).filter(field => !sealable(current[field]))
        .map(field => [field, current[field]]));
      await openRecord(collection, current);
      if (!Object.keys(plain).length) return false;
      const patch = await sealPatch(collection, current, plain);
      await target.update({ data: patch });
      return true;
    });
    if (changed) migrated += 1;
  }
  return { scanned: page.length, migrated, next: page.length === pageSize ? page[page.length - 1]._id : '' };
}

module.exports = { sealPatch, openRecord, migratePage };
