const { recordBinding } = require('./migration.js');
const { MEDIA_FIELDS, matchLegacyFiles } = require('./legacy-media.js');

function createLiveRecords(codec, call, session, keys, media, registry) {
  const { role, coupleId: spaceId, encryptionGeneration: generation } = session;
  const job = { spaceId, generation };
  const shared = codec.agree(keys.device, keys.peer);

  async function request(action, collection, options) {
    return call(action, Object.assign({ generation, collection }, options));
  }

  function open(row) {
    if (row.audience === 'private' && row.owner !== role) throw new Error('无权打开此私密记录');
    const copy = codec.open(recordBinding(job, row), row.sealed, row.audience === 'private' ? keys.owner : shared);
    if (!copy || !copy.data || typeof copy.data !== 'object') throw new Error('加密记录格式无效');
    return copy;
  }

  function alias(entry) {
    const id = 'cloud://withme-encrypted/' + entry.assetId + '.bin';
    registry.set(id, entry);
    return id;
  }

  function display(value, attachments) {
    if (Array.isArray(value)) return value.map(item => display(item, attachments));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).map(function (key) {
      const item = value[key];
      if (MEDIA_FIELDS.has(key) && typeof item === 'string' && item.startsWith('cloud://')) {
        return [key, attachments[item] ? alias(attachments[item]) : ''];
      }
      return [key, display(item, attachments)];
    }));
  }

  function toView(row, copy) {
    const item = Object.assign(display(copy.data, copy.media || {}), { _id: row.id, coupleId: spaceId });
    if (row.collection === 'footprint') {
      item.footprintRevision = row.revision;
      item.canDeleteFootprint = row.owner === role;
    }
    if (row.owner !== role) {
      ['who', 'from'].forEach(function (field) {
        if (item[field] === 'momo' || item[field] === 'ta') item[field] = item[field] === 'momo' ? 'ta' : 'momo';
      });
    }
    return item;
  }

  async function listOne(collection) {
    const { list: rows } = await request('listEncryptedRecords', collection);
    return rows.map(row => toView(row, open(row)))
      .sort((left, right) => (right._createdAt || 0) - (left._createdAt || 0));
  }

  function attachNotes(footprint, notes) {
    const my = notes.find(note => note._id === footprint._id + ':' + role);
    const other = notes.find(note => note._id === footprint._id + ':' + (role === 'A' ? 'B' : 'A'));
    footprint.footprintNotes = { momo: my && my.text || '', ta: other && other.text || '' };
    footprint.footprintFonts = { momo: my && my.fontId || '', ta: other && other.fontId || '' };
    return footprint;
  }

  async function list(collection) {
    if (collection !== 'timeline') return listOne(collection);
    const [timeline, footprints, notes] = await Promise.all([listOne('timeline'), listOne('footprint'), listOne('footprintNote')]);
    return timeline.concat(footprints.map(row => attachNotes(row, notes)))
      .sort((left, right) => (right._createdAt || 0) - (left._createdAt || 0));
  }

  async function read(collection, id) {
    const { row } = await request('readEncryptedRecord', collection, { id });
    if (row) return toView(row, open(row));
    if (collection !== 'timeline') return null;
    const footprint = await read('footprint', id);
    if (!footprint) return null;
    const notes = await Promise.all(['A', 'B'].map(side => read('footprintNote', id + ':' + side)));
    return attachNotes(footprint, notes.filter(Boolean));
  }

  async function put(collection, id, owner, value, existingMedia, revision) {
    const audience = collection === 'timeline' && value.visibility === 'self' ? 'private' : 'shared';
    const availableAt = collection === 'timeline' && audience === 'shared' ? Number(value.visibleAt) || 0 : 0;
    const binding = { collection, id, owner, audience, availableAt };
    const media = {};
    for (const reference of matchLegacyFiles(value)) {
      const entry = existingMedia[reference] || registry.get(reference);
      if (!entry) throw new Error('图片尚未加密');
      media[reference] = entry;
    }
    const copy = { data: value, media };
    const sealed = await codec.seal(recordBinding(job, binding), copy, audience === 'private' ? keys.owner : shared);
    const { row } = await request('putEncryptedRecord', collection, { id, revision, audience, availableAt, sealed });
    return toView(row, copy);
  }

  async function add(collection, data) {
    const id = await codec.newAssetId();
    const item = Object.assign({}, data, { _createdAt: Date.now() });
    if (collection === 'timeline' || collection === 'message') item.who = 'momo';
    if (collection === 'message') item.from = 'momo';
    return put(collection, id, role, item, {}, null);
  }

  async function update(collection, id, patch) {
    const { row } = await request('readEncryptedRecord', collection, { id });
    if (!row) throw new Error('加密记录不存在');
    const current = open(row);
    const edits = Object.assign({}, patch);
    ['_id', 'coupleId', '_createdAt', 'from', 'who'].forEach(key => { delete edits[key]; });
    const next = Object.assign({}, current.data, edits, { _updatedAt: Date.now() });
    await put(collection, id, row.owner, next, current.media || {}, row.revision);
  }

  async function putFixed(collection, id, patch) {
    const { row } = await request('readEncryptedRecord', collection, { id });
    const current = row ? open(row) : { data: {}, media: {} };
    const edits = typeof patch === 'function' ? patch(current.data) : patch;
    return put(collection, id, row ? row.owner : role, Object.assign({}, current.data, edits), current.media || {}, row ? row.revision : null);
  }

  async function remove(collection, id) {
    const { row } = await request('readEncryptedRecord', collection, { id });
    if (row) await request('removeEncryptedRecord', collection, { id, revision: row.revision });
  }

  async function mutateFootprint(operation, id, data) {
    const saveNote = noteId => putFixed('footprintNote', noteId + ':' + role, { text: data.text || '', fontId: data.fontId || '' });
    if (operation === 'create') {
      if (typeof data.requestId !== 'string' || !/^[0-9a-z]{8,32}$/.test(data.requestId)) throw new Error('足迹编号无效');
      id = 'footprint-' + role + '-' + data.requestId;
      if (!await read('footprint', id)) {
        const value = Object.assign({}, data, { kind: 'footprint', who: 'momo', _createdAt: Date.now() });
        delete value.text;
        delete value.fontId;
        await put('footprint', id, role, value, {}, null);
      }
      if (data.text || data.fontId) await saveNote(id);
      return { ok: true, item: await read('timeline', id) };
    }
    const { row } = await request('readEncryptedRecord', 'footprint', { id });
    if (!row) throw new Error('足迹不存在或已删除');
    if (operation === 'note') {
      await saveNote(id);
      return { ok: true };
    }
    if (!['details', 'delete'].includes(operation) || data.revision !== row.revision) {
      throw Object.assign(new Error('足迹已更新，请重新打开'), { code: 'FOOTPRINT_CONFLICT' });
    }
    const copy = open(row);
    const previous = matchLegacyFiles(copy.data);
    let next = new Set();
    let footprintRevision = row.revision;
    if (operation === 'delete') {
      await request('removeEncryptedRecord', 'footprint', { id, revision: row.revision });
    } else {
      const edits = Object.assign({}, data);
      ['text', 'fontId', 'revision', 'includeNote'].forEach(key => { delete edits[key]; });
      const merged = Object.assign({}, copy.data, edits, { _updatedAt: Date.now() });
      next = matchLegacyFiles(merged);
      const updated = await put('footprint', id, row.owner, merged, copy.media || {}, row.revision);
      footprintRevision = updated.footprintRevision;
      if (data.includeNote) await saveNote(id);
    }
    const retiredPhotos = Array.from(previous).filter(reference => !next.has(reference)).map(function (reference) {
      return copy.media && copy.media[reference] ? alias(copy.media[reference]) : reference;
    });
    return { ok: true, retiredPhotos, retiredCover: retiredPhotos[0] || '', footprintRevision };
  }

  async function uploadImage(path) {
    return alias(await media.uploadLocal(job, path));
  }

  async function openImages(ids) {
    const result = new Map();
    for (const id of new Set(ids || [])) {
      const entry = registry.get(id);
      if (entry) result.set(id, await media.render(job, entry));
    }
    return result;
  }

  return { list, read, add, update, remove, putFixed, uploadImage, openImages, mutateFootprint };
}

module.exports = { createLiveRecords };
