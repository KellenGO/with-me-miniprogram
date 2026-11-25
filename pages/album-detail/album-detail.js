/**
 * 相册内页：某个相册里的照片。
 *
 * 上传时带上当前 albumId，照片落进这个相册。
 * 「未分类」是个虚拟相册（id 传 __unfiled__），
 * 往里头传照片等于 albumId 留空。
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');
const images = require('../../utils/images.js');
const theme = require('../../utils/theme.js');

const UNFILED = '__unfiled__';

Page({
  data: {
    loading: true,
    albumId: '',
    albumName: '',
    list: [],
    urls: [],
    uploading: false,
    themeStyle: theme.buildThemeStyle('oat'),
    skinKey: theme.DEFAULT_SKIN,
    myTint: 'oat',
    conceptLayout: false,
  },

  onLoad: function (query) {
    const prof = (getApp() && getApp().globalData && getApp().globalData.profile) || null;
    const t0 = theme.applyFromProfile(prof);
    const id = query && query.id ? decodeURIComponent(query.id) : '';
    const name = query && query.name ? decodeURIComponent(query.name) : '';
    this.setData({
      albumId: id,
      albumName: id === UNFILED ? '未分类' : name || '相册',
      themeStyle: t0.themeStyle,
      skinKey: t0.skinKey,
      myTint: t0.myTint,
      conceptLayout: theme.hasConceptLayout(t0.skinKey),
    });
    theme.syncNavBar(t0.myTheme);
    wx.setNavigationBarTitle({ title: id === UNFILED ? '未分类' : name || '相册' });
    this.refresh();
  },

  onShow: function () {
    if (this._previewingPhoto) {
      this._previewingPhoto = false;
      return;
    }
    if (this._choosingMedia) return;
    if (!this.data.loading) this.refresh();
  },

  onUnload: function () {
    this._unloaded = true;
    this._refreshSeq = (this._refreshSeq || 0) + 1;
  },

  onPullDownRefresh: function () {
    this.refresh().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  async refresh() {
    const seq = (this._refreshSeq || 0) + 1;
    this._refreshSeq = seq;
    try {
      const prof = (getApp() && getApp().globalData && getApp().globalData.profile) || null;
      const t = theme.applyFromProfile(prof);
      theme.syncNavBar(t.myTheme);
      const albumId = this.data.albumId;
      const [photos, albums] = await Promise.all([
        store.fetchAll('photo'),
        albumId === UNFILED ? store.fetchAll('album') : [],
      ]);
      if (this._unloaded || seq !== this._refreshSeq) return;
      const albumIds = new Set(albums.map(function (album) { return album._id; }));

      const list = photos
        .filter(function (p) {
          if (albumId === UNFILED) return !albumIds.has(p.albumId);
          return p.albumId === albumId;
        })
        .sort(function (a, b) {
          const da = String(a.date || '');
          const db2 = String(b.date || '');
          if (da !== db2) return da < db2 ? 1 : -1;
          return (b._createdAt || 0) - (a._createdAt || 0);
        });
      const urls = await store.getAlbumPhotoUrls(list.map(function (p) { return p.fileID; }));
      if (this._unloaded || seq !== this._refreshSeq) return;
      const displayList = list.map(function (p) {
        return Object.assign({}, p, {
          dateText: p.date ? time.monthDayText(p.date) : '',
          imageSrc: images.display(p.fileID, urls),
        });
      });

      this.setData({
        loading: false,
        list: displayList,
        urls: displayList.map(function (p) {
          return p.imageSrc;
        }),
        themeStyle: t.themeStyle,
        skinKey: t.skinKey,
        myTint: t.myTint,
        conceptLayout: theme.hasConceptLayout(t.skinKey),
      });
    } catch (error) {
      if (this._unloaded || seq !== this._refreshSeq) return;
      if (error && error.code === 'NOT_PAIRED') {
        wx.reLaunch({ url: '/pages/pair/pair' });
        return;
      }
      console.error('[album-detail] 加载失败', error);
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败，下拉重试', icon: 'none' });
    }
  },

  onConceptBack: function () {
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
    if (pages && pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.reLaunch({ url: '/pages/main/main' });
  },

  // ---------------- 上传 ----------------

  maxPickCount() {
    try {
      const info =
        typeof wx.getAppBaseInfo === 'function'
          ? wx.getAppBaseInfo()
          : typeof wx.getSystemInfoSync === 'function'
            ? wx.getSystemInfoSync()
            : null;
      const ver = String((info && info.SDKVersion) || '');
      const parts = ver.split('.').map(Number);
      if (parts.length >= 2 && (parts[0] > 2 || (parts[0] === 2 && parts[1] >= 25))) {
        return 20;
      }
      return ver ? 9 : 20;
    } catch (e) {
      return 20;
    }
  },

  choose: function () {
    if (this.data.uploading || this._choosingMedia) return;
    this._choosingMedia = true;
    const self = this;
    wx.chooseMedia({
      count: this.maxPickCount(),
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: function (res) {
        self.upload(res.tempFiles || []);
      },
      fail: function (error) {
        if (error && /cancel/i.test(error.errMsg || '')) return;
        console.error('[album-detail] 选图失败', error);
        wx.showToast({ title: '图片选择失败', icon: 'none' });
      },
      complete: function () {
        self._choosingMedia = false;
      },
    });
  },

  async upload(files) {
    if (this.data.uploading || files.length === 0) return;
    this.setData({ uploading: true });

    const today = time.formatDate(new Date());
    const albumId = this.data.albumId === UNFILED ? '' : this.data.albumId;
    let done = 0;
    let failed = 0;
    let lastError = null;

    for (let i = 0; i < files.length; i += 1) {
      wx.showLoading({
        title: '上传中 ' + (i + 1) + '/' + files.length,
        mask: true,
      });
      let fileID;
      try {
        const ext = this.extOf(files[i].tempFilePath);
        const cloudPath =
          'couple-photos/' + today + '/' + store.newId() + ext;
        fileID = await images.save(files[i].tempFilePath, cloudPath);
        await store.addItem('photo', {
          fileID: fileID,
          caption: '',
          date: today,
          who: 'momo',
          albumId: albumId,
        });
        done += 1;
      } catch (error) {
        if (fileID) {
          await images.remove(fileID).catch(function (cleanupError) {
            console.warn('[album-detail] 清理图片失败', cleanupError);
          });
        }
        failed += 1;
        lastError = error;
        console.error('[album-detail] 单张上传失败', error);
      }
    }

    wx.hideLoading();
    this.setData({ uploading: false });
    wx.showToast({
      title:
        failed > 0
          ? done > 0
            ? failed + ' 张上传失败'
            : images.errorTitle(lastError)
          : '已保存',
      icon: 'none',
    });
    this.refresh();
  },

  extOf: function (path) {
    const m = /\.([a-zA-Z0-9]+)$/.exec(String(path || ''));
    return m ? '.' + m[1].toLowerCase() : '.jpg';
  },

  // ---------------- 照片操作 ----------------

  preview: function (e) {
    const index = Number(e.currentTarget.dataset.index) || 0;
    const current = this.data.urls[index];
    if (!current) return;
    this._previewingPhoto = true;
    wx.previewImage({
      current: current,
      urls: this.data.urls.filter(Boolean),
      fail: () => { this._previewingPhoto = false; },
    });
  },

  editCaption: function (e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.list.filter(function (p) {
      return p._id === id;
    })[0];
    if (!item) return;
    const self = this;
    wx.showModal({
      title: '照片说明',
      editable: true,
      placeholderText: '照片说明（选填）',
      content: item.caption || '',
      success: async function (res) {
        if (!res.confirm) return;
        try {
          await store.updateItem('photo', id, {
            caption: String(res.content || '').trim(),
          });
          self.refresh();
        } catch (error) {
          console.error('[album-detail] 改说明失败', error);
          wx.showToast({ title: '保存失败', icon: 'none' });
        }
      },
    });
  },

  /** 长按照片：编辑说明 / 移出相册 / 删除。 */
  photoMenu: function (e) {
    const id = e.currentTarget.dataset.id;
    const self = this;
    const inAlbum = this.data.albumId !== UNFILED;

    const items = inAlbum ? ['编辑说明', '移出相册', '删除照片'] : ['编辑说明', '删除照片'];

    wx.showActionSheet({
      itemList: items,
      success: function (res) {
        if (res.tapIndex === 0) {
          self.editCaption(e);
        } else if (inAlbum && res.tapIndex === 1) {
          self.moveOut(id);
        } else {
          self.removeById(id);
        }
      },
    });
  },

  /** 移出相册 = albumId 置空，回到未分类。 */
  async moveOut(id) {
    try {
      await store.updateItem('photo', id, { albumId: '' });
      this.refresh();
    } catch (error) {
      console.error('[album-detail] 移出失败', error);
      wx.showToast({ title: '移出失败', icon: 'none' });
    }
  },

  removeById: function (id) {
    const item = this.data.list.filter(function (p) {
      return p._id === id;
    })[0];
    if (!item) return;
    const self = this;

    wx.showModal({
      title: '删除照片？',
      content: item.fileID && item.fileID.indexOf('cloud://') === 0 ? '同时删除云端原图' : '',
      confirmText: '删除',
      confirmColor: '#c25e7e',
      success: async function (res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '删除中', mask: true });
        try {
          await store.removeItem('photo', item._id);
          let cleanupFailed = false;
          await images.remove(item.fileID).catch(function (error) {
            cleanupFailed = true;
            console.warn('[album-detail] 清理原图失败', error);
          });
          wx.hideLoading();
          if (cleanupFailed) {
            wx.showToast({ title: '照片已移除，原图清理失败', icon: 'none' });
          }
          self.refresh();
        } catch (error) {
          wx.hideLoading();
          console.error('[album-detail] 删除失败', error);
          wx.showToast({ title: '删除失败', icon: 'none' });
        }
      },
    });
  },
});
