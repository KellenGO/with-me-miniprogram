/**
 * 相册页：按「相册」组织照片。
 *
 * 为什么要相册：之前所有照片堆在一个网格里，照片一多就没法按主题看。
 * 现在一层结构就够了 —— 外面是相册列表（像个抽屉），点进去看这个相册的照片。
 *
 * 数据：
 *   album 集合  { _id, name, cover, count, order }
 *   photo 集合  { _id, fileID, caption, date, who, albumId }
 *
 * cover 存的是照片的 fileID，不是单独上传的封面图 —— 省一次上传，
 * 也让「最新一张自动当封面」这种效果免费得到。
 *
 * 老照片没有 albumId：一并归到「未分类」这个虚拟相册里，
 * 不强迫用户去整理历史数据。
 */

const store = require('../../utils/store.js');
const time = require('../../utils/time.js');

/** 虚拟相册：收纳没有归类的照片，不写进数据库。 */
const UNFILED = '__unfiled__';

Page({
  data: {
    loading: true,
    albums: [],
    unfiledCount: 0,
    totalPhotos: 0,

    // 新建 / 重命名相册
    naming: false,
    nameMode: 'create', // create | rename
    nameValue: '',
    renameId: '',
  },

  onLoad: function () {
    this.refresh();
  },

  onShow: function () {
    this.syncTabBar(this.data.naming);
    if (!this.data.loading) this.refresh();
  },

  syncTabBar(hidden) {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3, hidden: Boolean(hidden) });
    }
  },

  onPullDownRefresh: function () {
    this.refresh().then(function () {
      wx.stopPullDownRefresh();
    });
  },

  async refresh() {
    try {
      const results = await Promise.all([
        store.fetchAll('album'),
        store.fetchAll('photo'),
      ]);
      const rawAlbums = results[0];
      const photos = results[1];

      // 按相册统计照片，顺便记下最新一张当封面
      const byAlbum = {};
      photos.forEach(function (p) {
        const id = p.albumId || UNFILED;
        if (!byAlbum[id]) byAlbum[id] = [];
        byAlbum[id].push(p);
      });

      // 组内按日期倒序，第一张就是封面
      Object.keys(byAlbum).forEach(function (id) {
        byAlbum[id].sort(function (a, b) {
          const da = String(a.date || '');
          const db2 = String(b.date || '');
          if (da !== db2) return da < db2 ? 1 : -1;
          return (b._createdAt || 0) - (a._createdAt || 0);
        });
      });

      const albums = rawAlbums
        .slice()
        .sort(function (a, b) {
          const oa = Number(a.order) || 0;
          const ob = Number(b.order) || 0;
          if (oa !== ob) return oa - ob;
          return (a._createdAt || 0) - (b._createdAt || 0);
        })
        .map(function (a) {
          const list = byAlbum[a._id] || [];
          return {
            _id: a._id,
            name: a.name || '未命名相册',
            cover: list.length > 0 ? list[0].fileID : '',
            count: list.length,
            preview: list.slice(0, 3).map(function (p) {
              return p.fileID;
            }),
          };
        });

      const unfiled = byAlbum[UNFILED] || [];

      this.setData({
        loading: false,
        albums: albums,
        unfiledCount: unfiled.length,
        totalPhotos: photos.length,
      });
    } catch (error) {
      console.error('[album] 加载失败', error);
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败，下拉重试', icon: 'none' });
    }
  },

  // ---------------- 相册操作 ----------------

  openAlbum: function (e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name || '';
    wx.navigateTo({
      url:
        '/pages/album-detail/album-detail?id=' +
        encodeURIComponent(id) +
        '&name=' +
        encodeURIComponent(name),
    });
  },

  /** 打开命名弹层：新建和重命名共用一个。 */
  openCreate: function () {
    this.syncTabBar(true);
    this.setData({
      naming: true,
      nameMode: 'create',
      nameValue: '',
      renameId: '',
    });
  },

  openRename: function (e) {
    const id = e.currentTarget.dataset.id;
    const album = this.data.albums.filter(function (a) {
      return a._id === id;
    })[0];
    if (!album) return;
    this.syncTabBar(true);
    this.setData({
      naming: true,
      nameMode: 'rename',
      nameValue: album.name,
      renameId: id,
    });
  },

  closeNaming: function () {
    this.syncTabBar(false);
    this.setData({ naming: false });
  },

  onNameInput: function (e) {
    this.setData({ nameValue: e.detail.value });
  },

  async saveName() {
    const name = String(this.data.nameValue || '').trim();
    if (name === '') return this.toast('请输入相册名称');

    wx.showLoading({ title: '保存中', mask: true });
    try {
      if (this.data.nameMode === 'rename') {
        await store.updateItem('album', this.data.renameId, { name: name });
      } else {
        await store.addItem('album', {
          name: name,
          order: this.data.albums.length,
        });
      }
      wx.hideLoading();
      this.syncTabBar(false);
      this.setData({ naming: false });
      this.refresh();
    } catch (error) {
      wx.hideLoading();
      console.error('[album] 保存相册失败', error);
      this.toast('保存失败');
    }
  },

  /** 删除相册：只解绑照片，照片本身留在「未分类」里，不误删。 */
  removeAlbum: function (e) {
    const id = e.currentTarget.dataset.id;
    const album = this.data.albums.filter(function (a) {
      return a._id === id;
    })[0];
    if (!album) return;

    const self = this;
    wx.showModal({
      title: '删除相册「' + album.name + '」？',
      content:
        album.count > 0
          ? '里面的 ' + album.count + ' 张照片将移至「未分类」'
          : '相册内暂无照片',
      confirmText: '删除',
      confirmColor: '#c25e7e',
      success: async function (res) {
        if (!res.confirm) return;
        wx.showLoading({ title: '处理中', mask: true });
        try {
          // 先把照片解绑
          const photos = await store.fetchAll('photo');
          const inside = photos.filter(function (p) {
            return p.albumId === id;
          });
          for (let i = 0; i < inside.length; i += 1) {
            await store.updateItem('photo', inside[i]._id, { albumId: '' });
          }
          await store.removeItem('album', id);
          wx.hideLoading();
          self.refresh();
        } catch (error) {
          wx.hideLoading();
          console.error('[album] 删除相册失败', error);
          self.toast('删除失败');
        }
      },
    });
  },

  /** 长按相册弹菜单，比在卡片上塞两个按钮干净。 */
  albumMenu: function (e) {
    const id = e.currentTarget.dataset.id;
    const self = this;
    wx.showActionSheet({
      itemList: ['重命名', '删除相册'],
      success: function (res) {
        const fake = { currentTarget: { dataset: { id: id } } };
        if (res.tapIndex === 0) self.openRename(fake);
        if (res.tapIndex === 1) self.removeAlbum(fake);
      },
    });
  },

  toast(text) {
    wx.showToast({ title: text, icon: 'none' });
  },
});
