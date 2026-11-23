const nacl = require('./vendor/nacl-fast.js');
const { createContentClient, makeContent, readContent } = require('./content.js');
const { createMediaStore } = require('./media.js');

// 此环境中的原型通过专用测试函数同步。
const SHARED_TEST_ENV = 'cloud1-d8gqi5is99e70295c';
const VERSION = 1;
const MAX_TEXT_LENGTH = 500;
const MAX_CIPHERTEXT_LENGTH = 8192;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function encodeText(text) {
  const bytes = encodeURIComponent(text).match(/%[\dA-F]{2}|./g) || [];
  return Uint8Array.from(bytes, function (byte) {
    return byte.length === 3 ? parseInt(byte.slice(1), 16) : byte.charCodeAt(0);
  });
}

function decodeText(bytes) {
  const hex = Array.from(bytes, function (byte) {
    return '%' + byte.toString(16).padStart(2, '0');
  });
  return decodeURIComponent(hex.join(''));
}

function createCodec(api) {
  function toBase64(bytes) {
    return api.arrayBufferToBase64(bytes.slice().buffer);
  }

  function fromBase64(value, maxLength) {
    if (typeof value !== 'string' || value.length > maxLength || value.length % 4 !== 0 || !BASE64.test(value)) {
      throw new Error('加密数据格式无效');
    }
    return new Uint8Array(api.base64ToArrayBuffer(value));
  }

  function keyBytes(key) {
    const bytes = fromBase64(key, 44);
    if (bytes.length !== nacl.secretbox.keyLength || toBase64(bytes) !== key) {
      throw new Error('测试密钥格式无效');
    }
    return bytes;
  }

  function randomBytes(length) {
    return new Promise(function (resolve, reject) {
      if (typeof api.getRandomValues !== 'function') {
        reject(new Error('当前微信版本不支持安全随机数'));
        return;
      }
      api.getRandomValues({
        length: length,
        success: function (res) {
          const bytes = new Uint8Array(res && res.randomValues);
          if (bytes.length !== length) {
            reject(new Error('获取安全随机数失败'));
            return;
          }
          resolve(bytes);
        },
        fail: function () { reject(new Error('获取安全随机数失败')); },
      });
    });
  }

  async function sealBytes(bytes, key) {
    const nonce = await randomBytes(nacl.secretbox.nonceLength);
    return { nonce: nonce, ciphertext: nacl.secretbox(bytes, nonce, keyBytes(key)) };
  }

  function openBytes(ciphertext, nonce, secret) {
    const bytes = nacl.secretbox.open(ciphertext, nonce, secret);
    if (!bytes) throw new Error('密文校验失败');
    return bytes;
  }

  async function sealObject(value, key, maxLength) {
    const bytes = encodeText(JSON.stringify(value));
    if (Math.ceil((bytes.length + nacl.secretbox.overheadLength) / 3) * 4 > maxLength) {
      throw new Error('内容超过加密记录大小限制');
    }
    const { nonce, ciphertext } = await sealBytes(bytes, key);
    return { version: VERSION, nonce: toBase64(nonce), ciphertext: toBase64(ciphertext) };
  }

  function openObject(encrypted, secret, maxLength) {
    if (encrypted.version !== VERSION) throw new Error('加密版本无效');
    const nonce = fromBase64(encrypted.nonce, 32);
    const ciphertext = fromBase64(encrypted.ciphertext, maxLength);
    return JSON.parse(decodeText(openBytes(ciphertext, nonce, secret)));
  }

  async function sealFile(bytes, key) {
    const { nonce, ciphertext } = await sealBytes(bytes, key);
    const packet = new Uint8Array(1 + nonce.length + ciphertext.length);
    packet[0] = VERSION;
    packet.set(nonce, 1);
    packet.set(ciphertext, 1 + nonce.length);
    return packet.buffer;
  }

  function openFile(packet, key) {
    const bytes = new Uint8Array(packet);
    const offset = 1 + nacl.secretbox.nonceLength;
    if (bytes[0] !== VERSION || bytes.length <= offset + nacl.secretbox.overheadLength) {
      throw new Error('图片密文格式无效');
    }
    return openBytes(bytes.subarray(offset), bytes.subarray(1, offset), keyBytes(key));
  }

  function openMessage(encrypted, scope, secret) {
    const message = openObject(encrypted, secret, MAX_CIPHERTEXT_LENGTH);
    if (message.scope !== scope || (message.role !== 'A' && message.role !== 'B') ||
        typeof message.text !== 'string' || !Number.isSafeInteger(message.sentAt)) {
      throw new Error('加密留言格式无效');
    }
    return message;
  }

  function devicePublicKey(privateKey) {
    return toBase64(nacl.box.keyPair.fromSecretKey(keyBytes(privateKey)).publicKey);
  }

  function pairingCode(scope, role, localPublicKey, peerPublicKey) {
    keyBytes(peerPublicKey);
    if (localPublicKey === peerPublicKey) throw new Error('双方设备公钥重复');
    const publicKeys = role === 'A' ? [localPublicKey, peerPublicKey] : [peerPublicKey, localPublicKey];
    const transcript = JSON.stringify(['withme-device-pairing-v1', scope, publicKeys]);
    return Array.from(nacl.hash(encodeText(transcript)).subarray(0, 32), function (byte) {
      return byte.toString(16).padStart(2, '0');
    }).join('');
  }

  function pairKey(privateKey, peerPublicKey) {
    const secret = keyBytes(privateKey);
    const peer = keyBytes(peerPublicKey);
    // TweetNaCl 的 box 不拒绝低阶点，先执行 RFC 7748 §6.1 的全零检查。
    const shared = nacl.scalarMult(secret, peer);
    if (shared.reduce(function (combined, byte) { return combined | byte; }, 0) === 0) {
      throw new Error('对方设备公钥无效');
    }
    return toBase64(nacl.box.before(peer, secret));
  }

  return {
    newKey: async function () { return toBase64(await randomBytes(nacl.secretbox.keyLength)); },
    newFileId: async function () {
      return Array.from(await randomBytes(16), byte => byte.toString(16).padStart(2, '0')).join('');
    },
    keyBytes: keyBytes,
    sealObject: sealObject,
    openObject: openObject,
    sealFile: sealFile,
    openFile: openFile,
    openMessage: openMessage,
    devicePublicKey: devicePublicKey,
    pairingCode: pairingCode,
    pairKey: pairKey,
  };
}

async function checkDevice(api) {
  const codec = createCodec(api);
  const privateA = await codec.newKey();
  const privateB = await codec.newKey();
  const publicA = codec.devicePublicKey(privateA);
  const publicB = codec.devicePublicKey(privateB);
  const codeA = codec.pairingCode('local-check', 'A', publicA, publicB);
  const codeB = codec.pairingCode('local-check', 'B', publicB, publicA);
  if (codeA !== codeB) throw new Error('本机设备核对码校验失败');
  const keyA = codec.pairKey(privateA, publicB);
  const keyB = codec.pairKey(privateB, publicA);
  const sample = { scope: 'local-check', role: 'A', text: '加密留言 🌙\n本机自检', sentAt: 1 };
  const encrypted = await codec.sealObject(sample, keyA, MAX_CIPHERTEXT_LENGTH);
  const opened = codec.openMessage(encrypted, sample.scope, codec.keyBytes(keyB));
  if (opened.text !== sample.text) throw new Error('本机解密校验失败');

  const fileKey = await codec.newKey();
  const sampleImage = fromSampleImage(api);
  const packet = await codec.sealFile(sampleImage, fileKey);
  const photo = makeContent(sample.scope, 'A', 'photo', { name: '合照', fileKey: fileKey });
  const sealedPhoto = await codec.sealObject(photo, keyA, MAX_CIPHERTEXT_LENGTH);
  const openedPhoto = readContent(codec.openObject(sealedPhoto, codec.keyBytes(keyB), MAX_CIPHERTEXT_LENGTH), sample.scope);
  const decodedImage = codec.openFile(packet, openedPhoto.data.fileKey);
  if (!nacl.verify(sampleImage, decodedImage)) throw new Error('本机图片解密校验失败');
}

function fromSampleImage(api) {
  // 固定的一像素 PNG，用于无需选取个人照片的本机自检。
  const sample = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPc0AAAAASUVORK5CYII=';
  return new Uint8Array(api.base64ToArrayBuffer(sample));
}

function createClient(api, env, accessCode) {
  if (typeof env !== 'string' || !/^[a-z0-9][a-z0-9-]{2,79}$/.test(env)) {
    throw new Error('请输入测试云环境 ID');
  }
  const sharedTestEnv = env === SHARED_TEST_ENV;
  if (sharedTestEnv && !/^[0-9a-f]{64}$/.test(accessCode)) {
    throw new Error('请输入测试通行码');
  }
  api.cloud.init({ env: env });
  const codec = createCodec(api);

  async function call(action, data) {
    const request = Object.assign({ action: action }, data);
    if (sharedTestEnv) request.accessCode = accessCode;
    const res = await api.cloud.callFunction({
      name: sharedTestEnv ? 'withmeE2eeTest' : 'coupleSync',
      config: { env: env },
      data: request,
    });
    if (!res || !res.result || res.result.ok !== true) {
      throw new Error((res && res.result && res.result.message) || '云函数响应异常');
    }
    return res.result;
  }

  function scopeFor(session) {
    if (!session || !session.coupleId || (session.role !== 'A' && session.role !== 'B')) {
      throw new Error('请先加入测试空间');
    }
    return 'withme-e2ee-message:' + env + ':' + session.coupleId;
  }

  function loadKey(session) {
    const key = api.getStorageSync(scopeFor(session));
    if (!key) return '';
    codec.keyBytes(key);
    return key;
  }

  function saveKey(session, key) {
    api.setStorageSync(scopeFor(session), key);
    return key;
  }

  async function readPairing(session) {
    if (!session || !session.partnerJoined) throw new Error('请先完成测试配对');
    const scope = scopeFor(session);
    const deviceStorage = scope + ':device:' + session.role;
    const privateKey = api.getStorageSync(deviceStorage);
    const publicKey = privateKey ? codec.devicePublicKey(privateKey) : '';
    const result = await call('fetchAll', { collection: 'message' });
    const offers = (result.list || []).filter(function (item) {
      return item.keyOffer && item.keyOffer.version === VERSION;
    });
    const localOffer = offers.find(function (item) { return item.from === 'momo'; });
    const peerOffer = offers.find(function (item) { return item.from === 'ta'; });
    return { scope, deviceStorage, privateKey, publicKey, localOffer, peerOffer };
  }

  function currentPairing(session, pairing) {
    if (!pairing.localOffer) return { status: 'start' };
    if (pairing.localOffer.keyOffer.publicKey !== pairing.publicKey) return { status: 'recover' };
    if (!pairing.peerOffer) return { status: 'waiting' };
    const peerPublicKey = pairing.peerOffer.keyOffer.publicKey;
    const code = codec.pairingCode(pairing.scope, session.role, pairing.publicKey, peerPublicKey);
    return { status: 'confirm', code: code };
  }

  async function getPairing(session) {
    return currentPairing(session, await readPairing(session));
  }

  async function publishDevice(session) {
    const pairing = await readPairing(session);
    const state = currentPairing(session, pairing);
    if (state.status === 'recover') throw new Error('此空间已经配对，请导入恢复码');
    if (state.status !== 'start') return;
    let publicKey = pairing.publicKey;
    if (!publicKey) {
      const generated = await codec.newKey();
      const privateKey = api.getStorageSync(pairing.deviceStorage) || generated;
      api.setStorageSync(pairing.deviceStorage, privateKey);
      publicKey = codec.devicePublicKey(privateKey);
    }
    await call('addItem', { collection: 'message', data: { keyOffer: { version: VERSION, publicKey: publicKey } } });
  }

  async function confirmDevice(session, peerCode) {
    const pairing = await readPairing(session);
    const state = currentPairing(session, pairing);
    const normalized = peerCode.replace(/[\s-]/g, '').toLowerCase();
    if (state.status !== 'confirm' || state.code !== normalized) {
      throw new Error('核对码不一致，请在两台设备上重新核对');
    }
    const key = codec.pairKey(pairing.privateKey, pairing.peerOffer.keyOffer.publicKey);
    const existing = loadKey(session);
    if (existing && existing !== key) throw new Error('本机已保存此空间的密钥');
    return saveKey(session, key);
  }

  async function sendMessage(session, key, text) {
    if (!session || !session.partnerJoined) throw new Error('请先完成测试配对');
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT_LENGTH) {
      throw new Error('请输入 1–500 字的留言');
    }
    const message = {
      scope: scopeFor(session),
      role: session.role,
      text: text,
      sentAt: Date.now(),
    };
    const encrypted = await codec.sealObject(message, key, MAX_CIPHERTEXT_LENGTH);
    const result = await call('addItem', {
      collection: 'message',
      data: { encrypted: encrypted },
    });
    return result.item;
  }

  async function readMessages(session, key) {
    const scope = scopeFor(session);
    const secret = codec.keyBytes(key);
    const result = await call('fetchAll', { collection: 'message' });
    return (result.list || []).filter(function (item) { return item.encrypted; }).map(function (item) {
      try {
        const message = codec.openMessage(item.encrypted, scope, secret);
        return { id: item._id, mine: message.role === session.role, text: message.text, sentAt: message.sentAt };
      } catch (error) {
        return { id: item._id, unreadable: true };
      }
    });
  }

  async function recoverKey(session, input) {
    const key = input.trim();
    try {
      codec.keyBytes(key);
    } catch (error) {
      throw new Error('恢复码格式无效');
    }
    const history = await readMessages(session, key);
    if (history.length && history.every(function (item) { return item.unreadable; })) {
      throw new Error('恢复码无法解密历史留言');
    }
    return saveKey(session, key);
  }

  const client = {
    getSession: function () { return call('getSession'); },
    createSpace: function () { return call('createSpace'); },
    joinSpace: function (code) { return call('joinSpace', { inviteCode: code }); },
    loadKey: loadKey,
    recoverKey: recoverKey,
    getPairing: getPairing,
    publishDevice: publishDevice,
    confirmDevice: confirmDevice,
    sendMessage: sendMessage,
    readMessages: readMessages,
  };
  if (sharedTestEnv) {
    const content = createContentClient(api, codec, call, scopeFor, loadKey);
    const media = createMediaStore(api, codec, env);
    client.sendContent = content.sendContent;
    client.readContents = content.readContents;
    client.privateRecoveryCode = content.privateRecoveryCode;
    client.recoverPrivateKey = content.recoverPrivateKey;
    client.uploadImage = function (session, filePath) {
      if (!session || !session.partnerJoined || !loadKey(session)) throw new Error('请先核对测试设备');
      return media.upload(session.coupleId, filePath);
    };
    client.readImage = function (session, mediaRef) {
      if (!session || !session.partnerJoined || !loadKey(session)) throw new Error('请先核对测试设备');
      return media.read(session.coupleId, mediaRef);
    };
  }
  return client;
}

module.exports = { createClient: createClient, checkDevice: checkDevice, SHARED_TEST_ENV: SHARED_TEST_ENV };
