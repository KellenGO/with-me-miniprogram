const crypto = require('crypto');
const https = require('https');

const HOST = 'ssm.tencentcloudapi.com';
const ACTION = 'GetSecretValue';
const KEY_TTL = 5 * 60 * 1000;
const cache = new Map();

function unavailable() {
  return Object.assign(new Error('服务端加密密钥暂不可用，请稍后重试'), { code: 'STORAGE_KEY_UNAVAILABLE' });
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hmac(key, value) {
  return crypto.createHmac('sha256', key).update(value).digest();
}

function decodeKey(raw) {
  if (typeof raw !== 'string') return null;
  const encoded = raw.trim();
  if (!encoded) return null;
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) return null;
  return key;
}

function writeVersion() {
  const explicit = String(process.env.WITHME_STORAGE_KEY_VERSION || '').trim();
  if (explicit) return explicit;
  const secretName = String(process.env.WITHME_STORAGE_KEY_SECRET || '').trim();
  if (!secretName && String(process.env.WITHME_STORAGE_KEY || '').trim()) {
    return 'v1';
  }
  return '';
}

function readEnvKey(version) {
  const keysJson = String(process.env.WITHME_STORAGE_KEYS || '').trim();
  if (keysJson) {
    let parsed;
    try {
      parsed = JSON.parse(keysJson);
    } catch (_) {
      throw unavailable();
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw unavailable();
    }
    if (Object.prototype.hasOwnProperty.call(parsed, version)) {
      const key = decodeKey(parsed[version]);
      if (!key) throw unavailable();
      return key;
    }
  }

  if (/^[a-zA-Z0-9_]{1,64}$/.test(version)) {
    const verRaw = String(process.env['WITHME_STORAGE_KEY_' + version] || '').trim();
    if (verRaw) {
      const key = decodeKey(verRaw);
      if (!key) throw unavailable();
      return key;
    }
  }

  const singleRaw = String(process.env.WITHME_STORAGE_KEY || '').trim();
  if (singleRaw && version === writeVersion()) {
    const key = decodeKey(singleRaw);
    if (!key) throw unavailable();
    return key;
  }

  throw unavailable();
}

function requestSecret(name, version) {
  const { TENCENTCLOUD_SECRETID: id, TENCENTCLOUD_SECRETKEY: secret,
    TENCENTCLOUD_SESSIONTOKEN: token, TENCENTCLOUD_REGION: defaultRegion } = process.env;
  const region = process.env.WITHME_STORAGE_KEY_REGION || defaultRegion;
  if (!id || !secret || !token || !region) throw unavailable();

  const body = JSON.stringify({ SecretName: name, VersionId: version });
  const contentType = 'application/json; charset=utf-8';
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const scope = date + '/ssm/tc3_request';
  const signedHeaders = 'content-type;host;x-tc-action';
  const canonicalHeaders = 'content-type:' + contentType + '\nhost:' + HOST + '\nx-tc-action:' + ACTION.toLowerCase() + '\n';
  const canonicalRequest = ['POST', '/', '', canonicalHeaders, signedHeaders, sha256(body)].join('\n');
  const stringToSign = ['TC3-HMAC-SHA256', timestamp, scope, sha256(canonicalRequest)].join('\n');
  const signingKey = hmac(hmac(hmac('TC3' + secret, date), 'ssm'), 'tc3_request');
  const signature = hmac(signingKey, stringToSign).toString('hex');

  return new Promise(function (resolve, reject) {
    const req = https.request({ hostname: HOST, method: 'POST', path: '/', headers: {
      'Content-Type': contentType,
      'Content-Length': Buffer.byteLength(body),
      'X-TC-Action': ACTION,
      'X-TC-Version': '2019-09-23',
      'X-TC-Region': region,
      'X-TC-Timestamp': timestamp,
      'X-TC-Token': token,
      Authorization: 'TC3-HMAC-SHA256 Credential=' + id + '/' + scope + ', SignedHeaders=' + signedHeaders + ', Signature=' + signature,
    } }, function (res) {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', function (part) {
        data += part;
        if (data.length > 8192) req.destroy(unavailable());
      });
      res.on('error', () => reject(unavailable()));
      res.on('end', function () {
        try {
          const result = JSON.parse(data).Response;
          if (res.statusCode !== 200 || result.Error || result.SecretName !== name || result.VersionId !== version) throw unavailable();
          const key = decodeKey(result.SecretBinary || result.SecretString);
          if (!key) throw unavailable();
          resolve(key);
        } catch (_) { reject(unavailable()); }
      });
    });
    req.setTimeout(3000, () => req.destroy(unavailable()));
    req.on('error', () => reject(unavailable()));
    req.end(body);
  });
}

async function getKey(version) {
  if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(version || '')) throw unavailable();
  const name = String(process.env.WITHME_STORAGE_KEY_SECRET || '').trim();
  if (!name) return readEnvKey(version);
  const id = name + ':' + version;
  const now = Date.now();
  for (const [cachedId, entry] of cache) {
    if (entry.expires <= now) cache.delete(cachedId);
  }
  if (cache.has(id)) return cache.get(id).value;
  const value = requestSecret(name, version).catch(function () {
    const entry = cache.get(id);
    if (entry && entry.value === value) cache.delete(id);
    throw unavailable();
  });
  cache.set(id, { value, expires: now + KEY_TTL });
  return value;
}

module.exports = { getKey, writeVersion, unavailable };
