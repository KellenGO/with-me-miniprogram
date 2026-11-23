const nacl = require('./vendor/nacl-fast.js');

const VERSION = 1;
const MAX_RECORD = 256 * 1024;

function canonicalJson(value) {
  return JSON.stringify(value, function (key, item) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(name => [name, item[name]]));
  });
}

function encode(text) {
  const chunks = encodeURIComponent(text).match(/%[0-9A-F]{2}|./g) || [];
  return Uint8Array.from(chunks, chunk => chunk.length === 3 ? parseInt(chunk.slice(1), 16) : chunk.charCodeAt(0));
}

function decode(bytes) {
  return decodeURIComponent(Array.from(bytes, byte => '%' + byte.toString(16).padStart(2, '0')).join(''));
}

function createCodec(api) {
  function toBase64(bytes) {
    return api.arrayBufferToBase64(bytes.slice().buffer);
  }

  function fromBase64(value, length, max) {
    if (typeof value !== 'string' || !value || value.length > max || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
      throw new Error('加密数据格式无效');
    }
    const bytes = new Uint8Array(api.base64ToArrayBuffer(value));
    if ((length && bytes.length !== length) || toBase64(bytes) !== value) throw new Error('加密数据格式无效');
    return bytes;
  }

  function keyBytes(value) {
    return fromBase64(value, nacl.secretbox.keyLength, 44);
  }

  function randomBytes(length) {
    return new Promise(function (resolve, reject) {
      if (typeof api.getRandomValues !== 'function') {
        reject(new Error('当前微信版本不支持端到端加密'));
        return;
      }
      api.getRandomValues({
        length: length,
        success: function (result) {
          const bytes = new Uint8Array(result && result.randomValues);
          if (bytes.length === length) resolve(bytes);
          else reject(new Error('获取安全随机数失败'));
        },
        fail: function () { reject(new Error('获取安全随机数失败')); },
      });
    });
  }

  async function seal(binding, value, key) {
    const bytes = encode(canonicalJson([binding, value]));
    if (Math.ceil((bytes.length + nacl.secretbox.overheadLength) / 3) * 4 > MAX_RECORD) {
      throw new Error('内容超过加密记录大小限制');
    }
    const nonce = await randomBytes(nacl.secretbox.nonceLength);
    const ciphertext = nacl.secretbox(bytes, nonce, keyBytes(key));
    return { version: VERSION, nonce: toBase64(nonce), ciphertext: toBase64(ciphertext) };
  }

  function open(binding, sealed, key) {
    if (!sealed || sealed.version !== VERSION) throw new Error('不支持此加密版本');
    const nonce = fromBase64(sealed.nonce, nacl.secretbox.nonceLength, 32);
    const ciphertext = fromBase64(sealed.ciphertext, 0, MAX_RECORD);
    const decoded = nacl.secretbox.open(ciphertext, nonce, keyBytes(key));
    if (!decoded) throw new Error('记录密文校验失败');
    const data = JSON.parse(decode(decoded));
    if (!Array.isArray(data) || data.length !== 2 || canonicalJson(data[0]) !== canonicalJson(binding)) {
      throw new Error('记录密文与原位置不匹配');
    }
    return data[1];
  }

  function publicKey(privateKey) {
    return toBase64(nacl.box.keyPair.fromSecretKey(keyBytes(privateKey)).publicKey);
  }

  function proof(generation, keyA, keyB) {
    keyBytes(keyA);
    keyBytes(keyB);
    if (keyA === keyB) throw new Error('双方设备公钥相同');
    const transcript = encode(canonicalJson(['withme-pair-proof-v1', generation, keyA, keyB]));
    return Array.from(nacl.hash(transcript).subarray(0, 32), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function agree(privateKey, peerKey) {
    const secret = keyBytes(privateKey);
    const peer = keyBytes(peerKey);
    const shared = nacl.scalarMult(secret, peer);
    // Reject low-order points before deriving the NaCl box key.
    if (!shared.some(byte => byte !== 0)) throw new Error('对方设备公钥无效');
    return toBase64(nacl.box.before(peer, secret));
  }

  async function sealFile(bytes, key) {
    const nonce = await randomBytes(nacl.secretbox.nonceLength);
    const ciphertext = nacl.secretbox(bytes, nonce, keyBytes(key));
    const packet = new Uint8Array(1 + nonce.length + ciphertext.length);
    packet[0] = VERSION;
    packet.set(nonce, 1);
    packet.set(ciphertext, 1 + nonce.length);
    return packet.buffer;
  }

  function openFile(packet, key) {
    const bytes = new Uint8Array(packet);
    const offset = 1 + nacl.secretbox.nonceLength;
    if (bytes[0] !== VERSION || bytes.length <= offset + nacl.secretbox.overheadLength) throw new Error('图片密文格式无效');
    const opened = nacl.secretbox.open(bytes.subarray(offset), bytes.subarray(1, offset), keyBytes(key));
    if (!opened) throw new Error('图片密文校验失败');
    return opened;
  }

  return {
    newKey: async function () { return toBase64(await randomBytes(nacl.secretbox.keyLength)); },
    newAssetId: async function () {
      return Array.from(await randomBytes(16), byte => byte.toString(16).padStart(2, '0')).join('');
    },
    seal,
    open,
    publicKey,
    proof,
    agree,
    sealFile,
    openFile,
    fileDigest: bytes => toBase64(nacl.hash(bytes)),
  };
}

module.exports = { createCodec, canonicalJson, MAX_RECORD };
