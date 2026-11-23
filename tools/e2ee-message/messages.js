const nacl = require('./vendor/nacl-fast.js');

// With ME 正式项目的默认云环境。测试项目必须显式选择另一个环境。
const PRODUCTION_ENV = 'cloud1-d8gqi5is99e70295c';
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

  async function sealMessage(message, key) {
    const secret = keyBytes(key);
    const nonce = await randomBytes(nacl.secretbox.nonceLength);
    const ciphertext = nacl.secretbox(encodeText(JSON.stringify(message)), nonce, secret);
    return { version: VERSION, nonce: toBase64(nonce), ciphertext: toBase64(ciphertext) };
  }

  function openMessage(encrypted, scope, secret) {
    if (encrypted.version !== VERSION) throw new Error('加密版本无效');
    const nonce = fromBase64(encrypted.nonce, 32);
    const ciphertext = fromBase64(encrypted.ciphertext, MAX_CIPHERTEXT_LENGTH);
    const bytes = nacl.secretbox.open(ciphertext, nonce, secret);
    if (!bytes) throw new Error('密文校验失败');
    const message = JSON.parse(decodeText(bytes));
    if (message.scope !== scope || (message.role !== 'A' && message.role !== 'B') ||
        typeof message.text !== 'string' || !Number.isSafeInteger(message.sentAt)) {
      throw new Error('加密留言格式无效');
    }
    return message;
  }

  return {
    newKey: async function () { return toBase64(await randomBytes(nacl.secretbox.keyLength)); },
    keyBytes: keyBytes,
    sealMessage: sealMessage,
    openMessage: openMessage,
  };
}

async function checkDevice(api) {
  const codec = createCodec(api);
  const key = await codec.newKey();
  const sample = { scope: 'local-check', role: 'A', text: '加密留言 🌙\n本机自检', sentAt: 1 };
  const encrypted = await codec.sealMessage(sample, key);
  const opened = codec.openMessage(encrypted, sample.scope, codec.keyBytes(key));
  if (opened.text !== sample.text) throw new Error('本机解密校验失败');
}

function createClient(api, env) {
  if (typeof env !== 'string' || !/^[a-z0-9][a-z0-9-]{2,79}$/.test(env) || env === PRODUCTION_ENV) {
    throw new Error('请输入独立的测试云环境 ID');
  }
  api.cloud.init({ env: env });
  const codec = createCodec(api);

  async function call(action, data) {
    const res = await api.cloud.callFunction({
      name: 'coupleSync',
      config: { env: env },
      data: Object.assign({ action: action }, data),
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

  function importKey(session, input) {
    const key = input.trim();
    try {
      codec.keyBytes(key);
    } catch (error) {
      throw new Error('测试密钥格式无效');
    }
    api.setStorageSync(scopeFor(session), key);
    return key;
  }

  async function generateKey(session) {
    if (!session || session.role !== 'A') throw new Error('请在创建空间的设备生成密钥');
    const existing = loadKey(session);
    if (existing) return existing;
    const key = await codec.newKey();
    return loadKey(session) || importKey(session, key);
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
    const encrypted = await codec.sealMessage(message, key);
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

  return {
    getSession: function () { return call('getSession'); },
    createSpace: function () { return call('createSpace'); },
    joinSpace: function (code) { return call('joinSpace', { inviteCode: code }); },
    loadKey: loadKey,
    importKey: importKey,
    generateKey: generateKey,
    sendMessage: sendMessage,
    readMessages: readMessages,
  };
}

module.exports = { createClient: createClient, checkDevice: checkDevice };
