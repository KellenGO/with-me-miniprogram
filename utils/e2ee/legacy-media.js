const MEDIA_FIELDS = new Set(['bgImage', 'fileID', 'photoUrl', 'momoAvatar', 'coverUrl', 'url']);
const MAX_FILE_BYTES = 8 * 1024 * 1024;

function fileOperation(fs, method, options) {
  return new Promise(function (resolve, reject) {
    fs[method](Object.assign({}, options, { success: resolve, fail: reject }));
  });
}

function matchLegacyFiles(value, fields = MEDIA_FIELDS) {
  const files = new Set();
  function scan(node) {
    if (!node || typeof node !== 'object') return;
    for (const key of Object.keys(node)) {
      const item = node[key];
      if (fields.has(key) && typeof item === 'string' && item.startsWith('cloud://')) files.add(item);
      else scan(item);
    }
  }
  scan(value);
  return files;
}

async function clearRenderedImages(api) {
  if (!api.env || typeof api.getFileSystemManager !== 'function') return;
  const fs = api.getFileSystemManager();
  const dirPath = api.env.USER_DATA_PATH;
  try {
    const { files } = await fileOperation(fs, 'readdir', { dirPath });
    await Promise.all(files.filter(name => /^withme-e2ee-render-[0-9a-f]{32}\.(?:jpg|png|gif|webp)$/.test(name))
      .map(name => fileOperation(fs, 'unlink', { filePath: dirPath + '/' + name }).catch(function () {})));
  } catch (error) {
    // The platform can clear app files between sessions.
  }
}

function createLegacyMedia(api, codec, getMediaUrls, getEncryptedUrls) {
  async function download(fileID, legacy) {
    try {
      return await api.cloud.downloadFile({ fileID });
    } catch (error) {
      const getLinks = legacy ? getMediaUrls : getEncryptedUrls;
      if (!getLinks) throw error;
      const links = await getLinks([fileID]);
      const url = links.get(fileID);
      if (!url) throw error;
      const result = await api.downloadFile({ url });
      if (result.statusCode !== 200) throw new Error('旧图片下载失败');
      return result;
    }
  }

  async function read(fileID, legacy) {
    const { tempFilePath } = await download(fileID, legacy);
    if (!tempFilePath) throw new Error('图片下载失败');
    const fs = api.getFileSystemManager();
    const limit = legacy ? MAX_FILE_BYTES : MAX_FILE_BYTES + 41;
    try {
      const { stats } = await fileOperation(fs, 'stat', { path: tempFilePath });
      if (!stats || stats.size > limit) throw new Error('图片超过加密迁移大小限制');
      const { data } = await fileOperation(fs, 'readFile', { filePath: tempFilePath });
      if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength > limit) throw new Error('图片大小无效');
      return data;
    } finally {
      await fileOperation(fs, 'unlink', { filePath: tempFilePath }).catch(function () {});
    }
  }

  function checkPath(job, fileID, assetId) {
    const path = 'couples/' + job.spaceId + '/encrypted/' + job.generation + '/' + assetId + '.bin';
    if (!/^[0-9A-Za-z_-]+$/.test(job.spaceId) || !/^[0-9a-f]{64}$/.test(job.generation) || !/^[0-9a-f]{32}$/.test(assetId) ||
        typeof fileID !== 'string' || !fileID.startsWith('cloud://') || fileID.slice(8).split('/').slice(1).join('/') !== path) {
      throw new Error('密文图片路径不属于此空间');
    }
  }

  async function upload(job, bytes) {
    const key = await codec.newKey();
    const assetId = await codec.newAssetId();
    const fs = api.getFileSystemManager();
    const filePath = api.env.USER_DATA_PATH + '/withme-e2ee-upload-' + assetId + '.bin';
    try {
      await fileOperation(fs, 'writeFile', { filePath, data: await codec.sealFile(bytes, key) });
      const cloudPath = 'couples/' + job.spaceId + '/encrypted/' + job.generation + '/' + assetId + '.bin';
      const { fileID } = await api.cloud.uploadFile({ cloudPath, filePath });
      checkPath(job, fileID, assetId);
      return { fileID, assetId, key, digest: codec.fileDigest(bytes) };
    } finally {
      await fileOperation(fs, 'unlink', { filePath }).catch(function () {});
    }
  }

  async function prepare(job, record) {
    const media = {};
    for (const oldId of matchLegacyFiles(record.data)) {
      media[oldId] = await upload(job, new Uint8Array(await read(oldId, true)));
    }
    return media;
  }

  async function uploadLocal(job, filePath) {
    const fs = api.getFileSystemManager();
    const { stats } = await fileOperation(fs, 'stat', { path: filePath });
    if (!stats || stats.size > MAX_FILE_BYTES) throw new Error('图片超过加密大小限制');
    const { data } = await fileOperation(fs, 'readFile', { filePath });
    if (!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength > MAX_FILE_BYTES) throw new Error('图片大小无效');
    return upload(job, new Uint8Array(data));
  }

  async function readCached(job, entry) {
    checkPath(job, entry.fileID, entry.assetId);
    const fs = api.getFileSystemManager();
    const slot = parseInt(entry.assetId.slice(0, 2), 16) % 6;
    const cachePath = api.env.USER_DATA_PATH + '/withme-e2ee-media-cache-' + slot + '.bin';
    function open(packet) {
      const bytes = codec.openFile(packet, entry.key);
      if (codec.fileDigest(bytes) !== entry.digest) throw new Error('密文图片内容不一致');
      return bytes;
    }
    try {
      const { data } = await fileOperation(fs, 'readFile', { filePath: cachePath });
      return open(data);
    } catch (error) {
      // Cache slots can be reused by other attachments.
    }
    const packet = await read(entry.fileID, false);
    const bytes = open(packet);
    await fileOperation(fs, 'writeFile', { filePath: cachePath, data: packet }).catch(function () {});
    return bytes;
  }

  async function render(job, entry) {
    const bytes = await readCached(job, entry);
    const extension = bytes[0] === 0x89 && bytes[1] === 0x50 ? 'png' : bytes[0] === 0x47 ? 'gif' :
      bytes[0] === 0x52 && bytes[1] === 0x49 ? 'webp' : 'jpg';
    const fs = api.getFileSystemManager();
    const filePath = api.env.USER_DATA_PATH + '/withme-e2ee-render-' + entry.assetId + '.' + extension;
    await fileOperation(fs, 'writeFile', { filePath, data: bytes.slice().buffer });
    return filePath;
  }

  async function verify(job, record, media) {
    const expected = matchLegacyFiles(record.data);
    if (!media || Object.keys(media).length !== expected.size) throw new Error('旧图片尚未完成加密迁移');
    for (const oldId of expected) {
      const entry = media[oldId];
      if (!entry) throw new Error('缺少旧图片的密文副本');
      checkPath(job, entry.fileID, entry.assetId);
      const opened = codec.openFile(await read(entry.fileID, false), entry.key);
      if (codec.fileDigest(opened) !== entry.digest) throw new Error('迁移后的图片内容不一致');
    }
  }

  return { prepare, verify, uploadLocal, render };
}

module.exports = { createLegacyMedia, matchLegacyFiles, clearRenderedImages, MEDIA_FIELDS };
