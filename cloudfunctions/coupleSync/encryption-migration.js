const crypto = require('crypto');

const COLLECTION = 'encryptedMigration';
const TYPES = ['milestone', 'timeline', 'photo', 'album', 'message'];
const MAX_CIPHERTEXT = 256 * 1024;
const MEDIA_FIELDS = new Set(['bgImage', 'fileID', 'photoUrl', 'momoAvatar', 'coverUrl', 'url']);

function canonical(value) {
  return JSON.stringify(value, function (key, item) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(name => [name, item[name]]));
  });
}

function hash(value) {
  return crypto.createHash('sha256').update(canonical(value)).digest('hex');
}

function generationFor(space) {
  const members = ['withme-migration-v1', space._id, space.slotAOpenid, space.slotBOpenid];
  if (space.encryptionMembershipNonce) members.push(space.encryptionMembershipNonce);
  return hash(members);
}

function encryptedGeneration(space) {
  const generation = space.encryptionGeneration;
  return typeof generation === 'string' && generation === generationFor(space) ? generation : '';
}

function isEncrypted(value) {
  if (!value || value.version !== 1 || Object.keys(value).length !== 3) return false;
  const { nonce, ciphertext } = value;
  if (typeof nonce !== 'string' || typeof ciphertext !== 'string' || nonce.length !== 32 ||
      ciphertext.length > MAX_CIPHERTEXT || ciphertext.length % 4 !== 0) return false;
  const nonceBytes = Buffer.from(nonce, 'base64');
  const cipherBytes = Buffer.from(ciphertext, 'base64');
  return nonceBytes.length === 24 && cipherBytes.length > 16 && nonceBytes.toString('base64') === nonce &&
    cipherBytes.toString('base64') === ciphertext;
}

function canOwnRecord(collection, row, found) {
  const space = found.doc;
  if (row._creatorOpenid) return row._creatorOpenid === space['slot' + found.role + 'Openid'];
  if (collection === 'timeline' && row.visibility === 'self') return false;
  if (row.who === 'momo' || row.who === 'ta' || row.from === 'momo' || row.from === 'ta') {
    const storedWho = row.who === 'momo' || row.who === 'ta' ? row.who : row.from;
    return found.role === (storedWho === 'momo' ? 'A' : 'B');
  }
  // Legacy shared records without an author are assigned once, to slot A.
  return found.role === 'A';
}

function hasLegacyMedia(value) {
  if (!value || typeof value !== 'object') return false;
  return Object.keys(value).some(function (key) {
    const item = value[key];
    if (MEDIA_FIELDS.has(key) && typeof item === 'string') return item.startsWith('cloud://');
    return hasLegacyMedia(item);
  });
}

function makeCandidate(collection, id, data, found, visibility) {
  const audience = visibility && visibility.visibility === 'self' ? 'private' : 'shared';
  const date = Number(visibility && visibility.visibleAt) || 0;
  const availableAt = audience === 'shared' && Number.isSafeInteger(date) && date > 0 ? date : 0;
  const record = { collection, id, data, owner: found.role, audience, availableAt };
  return Object.assign(record, { sourceRevision: hash(record) });
}

function createMigrationHandlers(db, services) {
  async function devices(found, generation) {
    const { data } = await db.collection(COLLECTION).where({ spaceId: found.doc._id, generation, kind: 'device' }).limit(2).get();
    const result = { generation, role: found.role, publicA: '', publicB: '' };
    for (const row of data) {
      if (row.owner === 'A' || row.owner === 'B') result['public' + row.owner] = row.publicKey;
    }
    return result;
  }

  async function registerDevice(found, generation, publicKey) {
    if (typeof publicKey !== 'string' || publicKey.length !== 44 || Buffer.from(publicKey, 'base64').length !== 32 ||
        Buffer.from(publicKey, 'base64').toString('base64') !== publicKey) {
      return services.error('INVALID_ARGS', '设备公钥无效');
    }
    const _id = hash([found.doc._id, generation, 'device', found.role]).slice(0, 32);
    const target = db.collection(COLLECTION);
    try {
      await target.add({ data: { _id, spaceId: found.doc._id, kind: 'device', generation, owner: found.role, publicKey } });
    } catch (error) {
      const { data } = await target.where({ _id, generation, owner: found.role, kind: 'device' }).limit(1).get();
      if (!data[0]) throw error;
      if (data[0].publicKey !== publicKey) return services.error('DEVICE_EXISTS', '此身份已有加密设备，请恢复密钥');
    }
    return { ok: true };
  }

  async function plan(found, only) {
    const space = found.doc;
    const generation = generationFor(space);
    const requested = only && ['footprint', 'footprintNote'].includes(only.collection) ? 'timeline' : only && only.collection;
    const types = only ? TYPES.filter(type => type === requested) : TYPES;
    const collections = await Promise.all(types.map(name => {
      if (!only) return services.fetchCollection(name, space._id);
      const id = only.collection === 'footprintNote' ? only.id.slice(0, -2) : only.id;
      return services.fetchOne(name, space._id, id);
    }));
    const records = [];
    const blocked = [];
    for (let i = 0; i < types.length; i += 1) {
      const collection = types[i];
      if (!only && found.role === 'A' && collections[i].length >= 5100) {
        blocked.push({ collection, reason: 'legacy-page-limit' });
      }
      for (const row of collections[i]) {
        if (row.kind === 'footprint' && collection === 'timeline') {
          const authoredNote = row['footprintNote' + found.role];
          if (authoredNote && authoredNote.author === space['slot' + found.role + 'Openid']) {
            records.push(makeCandidate('footprintNote', row._id + ':' + found.role,
              { footprintId: row._id, text: authoredNote.text, fontId: authoredNote.fontId || '' }, found));
          }
        }
        if (!canOwnRecord(collection, row, found)) {
          const formerOwner = row._creatorOpenid && row._creatorOpenid !== space.slotAOpenid && row._creatorOpenid !== space.slotBOpenid;
          const missingPrivateOwner = !row._creatorOpenid && collection === 'timeline' && row.visibility === 'self';
          if ((formerOwner || missingPrivateOwner) && found.role === 'A') blocked.push({ collection, id: row._id, reason: 'unavailable-owner' });
          continue;
        }
        const data = services.translateItem(row, found.role, space);
        if (data.kind === 'footprint') {
          delete data.footprintNotes;
          delete data.footprintFonts;
          delete data.canDeleteFootprint;
        }
        const target = collection === 'timeline' && data.kind === 'footprint' ? 'footprint' : collection;
        records.push(makeCandidate(target, row._id, data, found, target === 'timeline' ? row : null));
      }
    }
    if (!only || requested === 'profile' || requested === 'spaceProfile') {
      const profile = services.translateProfile(space, found.role);
      const own = {};
      ['momoName', 'momoBio', 'momoAvatar', 'momoGender', 'momoTheme', 'momoSkin', 'statusMomo', 'statusAutoMomo']
        .forEach(function (key) { if (profile[key] !== undefined) own[key] = profile[key]; });
      own.statusHistory = (profile.statusHistory || []).filter(entry => entry.who === 'momo');
      records.push(makeCandidate('profile', found.role, own, found));
      if (found.role === 'A') records.push(makeCandidate('spaceProfile', 'common', { startDate: space.startDate || '' }, found));
    }
    if (!only && found.role === 'A') {
      const promises = await services.fetchCollection('promise', space._id);
      if (promises.length) blocked.push({ collection: 'promise', reason: 'unsupported-legacy-agreements', count: promises.length });
    }
    const mediaRecords = records.filter(row => hasLegacyMedia(row.data)).length;
    return { spaceId: space._id, generation, records, blocked, mediaRecords };
  }

  function docId(found, generation, collection, id) {
    return hash([found.doc._id, generation, collection, id]).slice(0, 32);
  }

  async function readCopy(found, generation, collection, id) {
    const _id = docId(found, generation, collection, id);
    const result = await db.collection(COLLECTION).where({ _id }).limit(1).get();
    const row = result.data && result.data[0];
    if (!row || row.spaceId !== found.doc._id || row.owner !== found.role || row.generation !== generation) return null;
    return row;
  }

  async function stage(found, job, event) {
    const incoming = event.record;
    const source = job.records.find(row => row.collection === incoming.collection && row.id === incoming.id);
    if (!source || source.sourceRevision !== incoming.sourceRevision) {
      return services.error('SOURCE_CHANGED', '旧记录已修改，请刷新迁移清单');
    }
    const _id = docId(found, job.generation, source.collection, source.id);
    const stored = {
      _id, spaceId: job.spaceId, generation: job.generation, collection: source.collection,
      id: source.id, owner: source.owner, audience: source.audience, availableAt: source.availableAt,
      sourceRevision: source.sourceRevision, revision: 0, kind: 'record', sealed: incoming.sealed,
    };
    const previous = await readCopy(found, job.generation, source.collection, source.id);
    if (!previous) {
      try {
        await db.collection(COLLECTION).add({ data: stored });
      } catch (error) {
        const raced = await readCopy(found, job.generation, source.collection, source.id);
        if (!raced || raced.sourceRevision !== source.sourceRevision) throw error;
      }
    } else if (previous.sourceRevision !== source.sourceRevision) {
      const changes = Object.assign({}, stored);
      delete changes._id;
      const result = await db.collection(COLLECTION).where({ _id, sourceRevision: previous.sourceRevision }).update({ data: changes });
      if (result.stats.updated !== 1) return services.error('SOURCE_CHANGED', '迁移副本已更新，请重试');
    }
    return { ok: true };
  }

  async function review(found) {
    const space = found.doc;
    const [a, b] = await Promise.all(['A', 'B'].map(role => plan({ doc: space, role })));
    const generation = generationFor(space);
    const saved = new Map();
    const target = db.collection(COLLECTION);
    const pageSize = 100;
    for (let skip = 0; ; skip += pageSize) {
      const { data } = await target.where({ spaceId: space._id, generation, kind: 'record' })
        .orderBy('_id', 'asc').skip(skip).limit(pageSize).get();
      for (const row of data) saved.set(row._id, row);
      if (data.length < pageSize) break;
    }
    const summaries = [a, b].map(function (job) {
      const count = job.records.filter(function (item) {
        const row = saved.get(docId(found, generation, item.collection, item.id));
        return row && row.owner === item.owner && row.sourceRevision === item.sourceRevision && isEncrypted(row.sealed);
      }).length;
      return { count, total: job.records.length, blocked: job.blocked.length };
    });
    return { ok: true, summaries };
  }

  function mayRead(row, role, now) {
    return row.owner === role || (row.audience === 'shared' && row.availableAt <= now);
  }

  function canWrite(collection, owner, role) {
    return owner === role || ['milestone', 'photo', 'album', 'spaceProfile', 'footprint'].includes(collection);
  }

  function exportRow(row) {
    const { collection, id, owner, audience, availableAt, sealed, revision } = row;
    return { collection, id, owner, audience, availableAt, sealed, revision };
  }

  async function live(found, event, generation) {
    if (encryptedGeneration(found.doc) !== generation || event.generation !== generation) {
      return services.error('ENCRYPTION_STATE', '加密空间尚未就绪');
    }
    const collection = event.collection;
    if (!TYPES.includes(collection) && !['profile', 'footprint', 'footprintNote', 'spaceProfile'].includes(collection)) {
      return services.error('INVALID_ARGS', '不支持此加密记录类型');
    }
    const rows = db.collection(COLLECTION);
    const filter = { spaceId: found.doc._id, generation, kind: 'record', collection };
    if (event.action === 'listEncryptedRecords') {
      const data = [];
      const count = 100;
      const now = Date.now();
      for (let offset = 0; ; offset += count) {
        const batch = await rows.where(filter).orderBy('_id', 'asc').skip(offset).limit(count).get();
        data.push(...batch.data.filter(row => mayRead(row, found.role, now)).map(exportRow));
        if (batch.data.length < count) break;
      }
      return { ok: true, list: data };
    }
    const id = event.id;
    if (typeof id !== 'string' || !id || id.length > 160) return services.error('INVALID_ARGS', '加密记录编号无效');
    const lookup = await rows.where(Object.assign({}, filter, { id })).limit(1).get();
    const previous = lookup.data[0];
    const visible = previous && mayRead(previous, found.role, Date.now());
    if (event.action === 'readEncryptedRecord') return { ok: true, row: visible ? exportRow(previous) : null };
    if (previous && !visible) {
      return services.error('FORBIDDEN', '无权访问此加密记录');
    }
    if (previous && !canWrite(collection, previous.owner, found.role)) return services.error('FORBIDDEN', '无权修改此加密记录');
    if (event.action === 'removeEncryptedRecord') {
      if (!previous) return { ok: true };
      if (collection === 'footprint' && previous.owner !== found.role) return services.error('FORBIDDEN', '只有创建者可以删除足迹');
      const result = await rows.where({ _id: previous._id, revision: event.revision }).remove();
      return result.stats.removed === 1 ? { ok: true } : services.error('ENCRYPTION_CONFLICT', '加密记录已更新');
    }

    const { sealed, audience, availableAt } = event;
    if (!isEncrypted(sealed) || !['shared', 'private'].includes(audience) || !Number.isSafeInteger(availableAt) ||
        availableAt < 0 || (audience === 'private' && availableAt !== 0) ||
        (collection !== 'timeline' && (audience !== 'shared' || availableAt !== 0)) ||
        (collection === 'profile' && id !== found.role) ||
        (collection === 'spaceProfile' && id !== 'common') ||
        (collection === 'footprintNote' && !id.endsWith(':' + found.role))) {
      return services.error('INVALID_ARGS', '加密记录格式无效');
    }
    const owner = previous ? previous.owner : found.role;
    if (!previous) {
      if (event.revision !== null) return services.error('ENCRYPTION_CONFLICT', '加密记录已删除');
      const revision = 0;
      const row = Object.assign({}, filter, { _id: docId(found, generation, collection, id), id, owner, audience, availableAt, sealed, revision });
      try {
        await rows.add({ data: row });
      } catch (error) {
        const result = await rows.where({ _id: row._id }).limit(1).get();
        if (!result.data[0] || canonical(result.data[0].sealed) !== canonical(sealed)) throw error;
      }
      return { ok: true, row: exportRow(row) };
    }
    const changes = { sealed, audience, availableAt, revision: previous.revision + 1 };
    const result = await rows.where({ _id: previous._id, revision: event.revision }).update({ data: changes });
    return result.stats.updated === 1
      ? { ok: true, row: exportRow(Object.assign({}, previous, changes)) }
      : services.error('ENCRYPTION_CONFLICT', '加密记录已更新');
  }

  return async function (found, event) {
    if (!found || !found.doc.slotAOpenid || !found.doc.slotBOpenid) return services.error('NOT_PAIRED', '请先完成配对');
    const generation = generationFor(found.doc);
    if (found.doc.encryptionGeneration && found.doc.encryptionGeneration !== generation) {
      return services.error('ENCRYPTION_STATE', '配对已变更，原加密会话已关闭');
    }
    if (['listEncryptedRecords', 'readEncryptedRecord', 'putEncryptedRecord', 'removeEncryptedRecord'].includes(event.action)) {
      return live(found, event, generation);
    }
    if (found.doc.encryptionGeneration && event.action !== 'getEncryptionDevices') {
      return services.error('ENCRYPTION_STATE', '此空间已进入加密读写流程');
    }
    if (event.action === 'getEncryptionDevices') return { ok: true, devices: await devices(found, generation) };
    if (event.action === 'reviewEncryptionMigration') {
      if (event.generation !== generation) return services.error('SOURCE_CHANGED', '配对已更新，请刷新迁移清单');
      return review(found);
    }
    if (event.action === 'registerEncryptionDevice') {
      if (event.generation !== generation) return services.error('SOURCE_CHANGED', '配对已更新，请刷新');
      return registerDevice(found, generation, event.publicKey);
    }
    if (event.action === 'readEncryptionMigration') {
      if (event.generation !== generation || typeof event.collection !== 'string' || typeof event.id !== 'string') {
        return services.error('SOURCE_CHANGED', '配对或记录已更新');
      }
      const row = await readCopy(found, generation, event.collection, event.id);
      return { ok: true, row };
    }
    if (event.action === 'planEncryptionMigration') return { ok: true, job: await plan(found) };
    if (event.generation !== generation) return services.error('SOURCE_CHANGED', '配对已更新，请刷新迁移清单');
    if (!event.record || typeof event.record.id !== 'string' || typeof event.record.collection !== 'string' ||
        Object.prototype.hasOwnProperty.call(event.record, 'data') || !isEncrypted(event.record.sealed)) {
      return services.error('INVALID_ARGS', '迁移只接受有效密文');
    }
    const job = await plan(found, event.record);
    return stage(found, job, event);
  };
}

module.exports = { createMigrationHandlers, encryptedGeneration };
