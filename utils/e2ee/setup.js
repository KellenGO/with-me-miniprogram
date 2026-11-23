const { createCodec } = require('./codec.js');
const { stageMigration } = require('./migration.js');
const { createLegacyMedia } = require('./legacy-media.js');
const { createLiveRecords } = require('./live-records.js');

const BACKUP_PREFIX = 'withme-sync-v1';

function createEncryptionSetup(api, call, getMediaUrls, registry = new Map()) {
  const codec = createCodec(api);
  const media = createLegacyMedia(api, codec, getMediaUrls, async function (fileList) {
    const result = await call('getEncryptedMediaUrls', { fileList });
    return new Map((result.fileList || []).filter(file => file.status === 0 && file.tempFileURL)
      .map(file => [file.fileID, file.tempFileURL]));
  });

  function storageKey(devices) {
    return 'withme_encryption_' + devices.generation + '_' + devices.role;
  }

  function localKeys(devices) {
    return api.getStorageSync(storageKey(devices)) || {};
  }

  async function readDevices() {
    const response = await call('getEncryptionDevices');
    const info = response.devices;
    if (!info || !/^[0-9a-f]{64}$/.test(info.generation) || !['A', 'B'].includes(info.role)) {
      throw new Error('加密设备信息无效');
    }
    return info;
  }

  function peerPublicKey(devices) {
    return devices.role === 'A' ? devices.publicB : devices.publicA;
  }

  function readyKeys(devices) {
    const keys = localKeys(devices);
    return keys.device && keys.owner && keys.peer &&
      devices['public' + devices.role] === codec.publicKey(keys.device) && keys.peer === peerPublicKey(devices) ? keys : null;
  }

  async function status() {
    const devices = await readDevices();
    const localPublic = devices['public' + devices.role];
    const saved = localKeys(devices);
    if (!localPublic) return { state: 'enable' };
    if (!saved.device || codec.publicKey(saved.device) !== localPublic) return { state: 'restore' };
    if (!peerPublicKey(devices)) return { state: 'waiting' };
    if (readyKeys(devices)) return { state: 'ready' };
    return { state: 'verify', code: codec.proof(devices.generation, devices.publicA, devices.publicB) };
  }

  async function register() {
    const devices = await readDevices();
    const current = localKeys(devices);
    if (devices['public' + devices.role]) return status();
    const generated = current.device || await codec.newKey();
    const latest = localKeys(devices);
    const device = latest.device || generated;
    api.setStorageSync(storageKey(devices), Object.assign({}, latest, { device }));
    await call('registerEncryptionDevice', { generation: devices.generation, publicKey: codec.publicKey(device) });
    return status();
  }

  async function verify(input) {
    const devices = await readDevices();
    const keys = localKeys(devices);
    if (!keys.device || devices['public' + devices.role] !== codec.publicKey(keys.device) || !peerPublicKey(devices)) {
      throw new Error('请先登记双方设备');
    }
    const expected = codec.proof(devices.generation, devices.publicA, devices.publicB);
    if (typeof input !== 'string' || input.replace(/[\s-]/g, '').toLowerCase() !== expected) {
      throw new Error('核对码不一致');
    }
    const peer = peerPublicKey(devices);
    codec.agree(keys.device, peer);
    if (keys.peer && keys.peer !== peer) throw new Error('对方公钥已变更，请检查配对');
    const owner = keys.owner || await codec.newKey();
    const latest = localKeys(devices);
    api.setStorageSync(storageKey(devices), { device: keys.device, owner: latest.owner || owner, peer });
    return { state: 'ready' };
  }

  async function backup() {
    const devices = await readDevices();
    const keys = readyKeys(devices);
    if (!keys) throw new Error('请先核对加密设备');
    const shared = codec.agree(keys.device, keys.peer);
    const sealed = await codec.seal([BACKUP_PREFIX, devices.generation, devices.role, keys.peer], { owner: keys.owner }, shared);
    return [BACKUP_PREFIX, devices.generation, devices.role, keys.device, keys.peer, sealed.nonce, sealed.ciphertext].join('.');
  }

  async function restore(input) {
    const devices = await readDevices();
    const parts = typeof input === 'string' ? input.trim().split('.') : [];
    const [prefix, generation, role, device, peer, nonce, ciphertext] = parts;
    if (parts.length !== 7 || prefix !== BACKUP_PREFIX || generation !== devices.generation || role !== devices.role ||
        !peer || peer !== peerPublicKey(devices) || codec.publicKey(device) !== devices['public' + role]) {
      throw new Error('恢复码与当前配对设备不匹配');
    }
    const shared = codec.agree(device, peer);
    const { owner } = codec.open([prefix, generation, role, peer], { version: 1, nonce, ciphertext }, shared);
    codec.publicKey(owner);
    const current = localKeys(devices);
    if (current.owner && current.owner !== owner) throw new Error('本机已有私密内容密钥');
    api.setStorageSync(storageKey(devices), { device, owner, peer });
    return { state: 'ready' };
  }

  async function prepareCopies() {
    const devices = await readDevices();
    const keys = readyKeys(devices);
    if (!keys) throw new Error('请先核对加密设备');
    const { job } = await call('planEncryptionMigration');
    if (!job || job.generation !== devices.generation) throw new Error('配对已变更，请重试');
    const shared = codec.agree(keys.device, keys.peer);
    const result = await stageMigration(job, {
      codec,
      prepareMedia: media.prepare,
      verifyMedia: media.verify,
      keyFor: record => record.audience === 'private' ? keys.owner : shared,
      readStaged: async function (record) {
        const response = await call('readEncryptionMigration', {
          generation: job.generation, collection: record.collection, id: record.id,
        });
        return response.row;
      },
      stage: record => call('stageEncryptionMigration', { generation: job.generation, record }),
    });
    const latest = await call('planEncryptionMigration');
    const verified = new Map(result.verified.map(entry => [JSON.stringify([entry.collection, entry.id]), entry.sourceRevision]));
    if (latest.job.generation !== job.generation || latest.job.records.length !== result.verified.length ||
        latest.job.records.some(function (record) {
          return verified.get(JSON.stringify([record.collection, record.id])) !== record.sourceRevision;
        })) throw new Error('旧记录在迁移期间更新，请重试');
    return { count: result.verified.length, written: result.written, blocked: latest.job.blocked.length, mediaRecords: latest.job.mediaRecords };
  }

  async function liveRecords(session) {
    const devices = await readDevices();
    const keys = readyKeys(devices);
    if (!keys || session.encryptionGeneration !== devices.generation || session.role !== devices.role) {
      throw new Error('请恢复此空间的加密设备');
    }
    return createLiveRecords(codec, call, session, keys, media, registry);
  }

  async function reviewCopies() {
    const devices = await readDevices();
    const { summaries } = await call('reviewEncryptionMigration', { generation: devices.generation });
    return summaries;
  }

  return { status, register, verify, backup, restore, prepareCopies, reviewCopies, liveRecords };
}

module.exports = { createEncryptionSetup };
