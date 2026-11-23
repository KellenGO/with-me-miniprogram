const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
// 版本号、24 字节 nonce 和 16 字节认证标签。
const MAX_PACKET_BYTES = MAX_IMAGE_BYTES + 41;
const CACHE_SLOTS = 6;
const FILE_ID = /^[0-9a-f]{32}$/;

function fileOperation(fs, method, options) {
  return new Promise(function (resolve, reject) {
    fs[method](Object.assign({}, options, { success: resolve, fail: reject }));
  });
}

async function readBytes(fs, filePath, limit) {
  const info = await fileOperation(fs, 'stat', { path: filePath });
  if (!info.stats || info.stats.size > limit) throw new Error('图片超过测试大小限制');
  const result = await fileOperation(fs, 'readFile', { filePath: filePath });
  if (!(result.data instanceof ArrayBuffer) || !result.data.byteLength || result.data.byteLength > limit) {
    throw new Error('图片文件大小无效');
  }
  return result.data;
}

function cloudPath(scopeId, assetId) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(scopeId) || !FILE_ID.test(assetId)) throw new Error('图片路径无效');
  return 'withme-e2ee-test/' + scopeId + '/' + assetId + '.bin';
}

function createMediaStore(api, codec, env) {
  function checkFileId(fileID, expectedPath) {
    const format = /^cloud:\/\/([^/]+)\/(.+)$/.exec(fileID);
    if (!format || (format[1] !== env && !format[1].startsWith(env + '.')) || format[2] !== expectedPath) {
      throw new Error('图片文件不属于测试空间');
    }
  }

  async function upload(scopeId, filePath) {
    const fs = api.getFileSystemManager();
    const bytes = await readBytes(fs, filePath, MAX_IMAGE_BYTES);
    const assetId = await codec.newFileId();
    const path = cloudPath(scopeId, assetId);
    const fileKey = await codec.newKey();
    const packet = await codec.sealFile(new Uint8Array(bytes), fileKey);
    const encryptedPath = api.env.USER_DATA_PATH + '/withme-e2ee-upload-' + assetId + '.bin';
    try {
      await fileOperation(fs, 'writeFile', { filePath: encryptedPath, data: packet });
      const result = await api.cloud.uploadFile({ config: { env }, cloudPath: path, filePath: encryptedPath });
      checkFileId(result.fileID, path);
      return { assetId, fileID: result.fileID, fileKey };
    } finally {
      await fileOperation(fs, 'unlink', { filePath: encryptedPath }).catch(function () {});
    }
  }

  async function read(scopeId, mediaRef) {
    if (!mediaRef) throw new Error('图片引用无效');
    const { assetId, fileID, fileKey } = mediaRef;
    const path = cloudPath(scopeId, assetId);
    checkFileId(fileID, path);
    codec.keyBytes(fileKey);
    const fs = api.getFileSystemManager();
    const slot = parseInt(assetId.slice(0, 2), 16) % CACHE_SLOTS;
    const cachePath = api.env.USER_DATA_PATH + '/withme-e2ee-image-cache-' + slot + '.bin';

    try {
      const packet = await readBytes(fs, cachePath, MAX_PACKET_BYTES);
      return codec.openFile(packet, fileKey);
    } catch (error) {
      // 缓存位可能已被其他图片占用，认证失败时重新下载。
    }

    const downloaded = await api.cloud.downloadFile({ config: { env }, fileID });
    if (!downloaded.tempFilePath) throw new Error('加密图片下载失败');
    try {
      const packet = await readBytes(fs, downloaded.tempFilePath, MAX_PACKET_BYTES);
      const bytes = codec.openFile(packet, fileKey);
      await fileOperation(fs, 'writeFile', { filePath: cachePath, data: packet }).catch(function () {});
      return bytes;
    } finally {
      await fileOperation(fs, 'unlink', { filePath: downloaded.tempFilePath }).catch(function () {});
    }
  }

  return { upload, read };
}

module.exports = { createMediaStore };
