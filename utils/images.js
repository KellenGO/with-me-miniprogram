/** 图片与数据使用同一种存储模式；本地文件必须持久保存。 */
const store = require('./store.js');

function display(src, urls) {
  if (typeof src !== 'string') return '';
  if (!src.startsWith('cloud://')) return src;
  return (urls && urls.get(src)) || '';
}

async function save(filePath, cloudPath) {
  if (await store.ensureMode()) {
    const coupleId = typeof store.getCoupleId === 'function' ? store.getCoupleId() : '';
    if (!coupleId) throw new Error('请先连接配对空间');
    const targetPath =
      coupleId && String(cloudPath).indexOf('couples/') !== 0
        ? 'couples/' + coupleId + '/' + String(cloudPath).replace(/^\/+/, '')
        : cloudPath;
    const uploaded = await wx.cloud.uploadFile({ filePath: filePath, cloudPath: targetPath });
    if (!uploaded || !uploaded.fileID) throw new Error('uploadFile returned no fileID');
    return uploaded.fileID;
  }

  return new Promise(function (resolve, reject) {
    const fs = wx.getFileSystemManager();
    fs.saveFile({
      tempFilePath: filePath,
      success: function (res) {
        if (res.savedFilePath) resolve(res.savedFilePath);
        else reject(new Error('saveFile returned no savedFilePath'));
      },
      fail: reject,
    });
  });
}

async function remove(fileID) {
  if (!fileID) return;
  if (fileID.indexOf('cloud://') === 0) {
    await store.deleteCloudFiles([fileID]);
    return;
  }
  return new Promise(function (resolve, reject) {
    wx.getFileSystemManager().removeSavedFile({
      filePath: fileID,
      success: resolve,
      fail: function (error) {
        const msg = String(error && (error.errMsg || error.message) || '');
        if (/not exist|no such file|ENOENT/i.test(msg)) resolve();
        else reject(error);
      },
    });
  });
}

function errorTitle(error) {
  const msg = String(error && (error.errMsg || error.message) || '');
  if (/permission|denied|authority|forbidden|权限/i.test(msg)) return '图片存储无权限';
  if (/quota|limit|storage.*full|space|空间/i.test(msg)) return '图片存储空间不足';
  if (/env|environment|云环境/i.test(msg)) return '云存储未就绪';
  if (/network|timeout|网络|超时/i.test(msg)) return '网络异常，请重试';
  return '图片保存失败';
}

module.exports = { save: save, remove: remove, errorTitle: errorTitle, display: display };
