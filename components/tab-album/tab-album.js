const store = require('../../utils/store.js');
const images = require('../../utils/images.js');
const tabBehavior = require('../../utils/tab-behavior.js');
const motion = require('../../utils/motion.js');

const UNFILED = '__unfiled__';

/** 概念版皮肤：页面标题与「未分类」的空相册插画 */
const CONCEPT_META = {
  village: { title: '小径相簿', art: 'camera-dog' },
  press: { title: '摄影版', art: 'camera-dog' },
  comic: { title: '照片分镜', art: 'camera-dog' },
  fridge: { title: '照片磁贴', art: 'camera-dog' },
};

Component({
  behaviors: [tabBehavior],

  data: {
    loading: true,
    albums: [],
    unfiledCount: 0,
    totalPhotos: 0,

    naming: false,
    namingMounted: false,
    namingVisible: false,
    nameMode: 'create',
    nameValue: '',
    renameId: '',

    conceptTitle: CONCEPT_META.village.title,
    conceptArt: '/images/journal/' + CONCEPT_META.village.art + '.png',
  },

  lifetimes: {
    attached: function () {
      this.refresh();
    },
    detached: function () {
      this._detached = true;
      this._refreshSeq = (this._refreshSeq || 0) + 1;
      motion.clearTimers(this);
    },
  },

  observers: {
    skinKey: function (skinKey) {
      // 概念版标题与空相册插画随皮肤切换；封面沿用各自第一张照片，不需要重算
      const meta = CONCEPT_META[skinKey] || CONCEPT_META.village;
      this.setData({
        conceptTitle: meta.title,
        conceptArt: '/images/journal/' + meta.art + '.png',
      });
    },
  },

  methods: {
    async refresh() {
      const seq = (this._refreshSeq || 0) + 1;
      this._refreshSeq = seq;
      try {
        const results = await Promise.all([
          store.fetchAll('album'),
          store.fetchAll('photo'),
        ]);
        if (this._detached || seq !== this._refreshSeq) return;
        const rawAlbums = results[0];
        const photos = results[1];
        this._maxOrder = rawAlbums.reduce(function (max, album) {
          const order = Number(album && album.order);
          return Number.isFinite(order) ? Math.max(max, order) : max;
        }, -1);

        const albumIds = new Set(rawAlbums.map(function (album) { return album._id; }));
        const byAlbum = Object.create(null);
        photos.forEach(function (p) {
          const id = albumIds.has(p.albumId) ? p.albumId : UNFILED;
          if (!byAlbum[id]) byAlbum[id] = [];
          byAlbum[id].push(p);
        });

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
              count: list.length,
              preview: list.slice(0, 3).map(function (p) {
                return p.fileID;
              }),
            };
          });

        const coverIds = [];
        albums.forEach(function (a) {
          a.preview.forEach(function (id) { coverIds.push(id); });
        });
        const urls = await store.getAlbumPhotoUrls(coverIds);
        if (this._detached || seq !== this._refreshSeq) return;
        albums.forEach(function (a) {
          a.preview = a.preview.map(function (id) { return images.display(id, urls); }).filter(Boolean);
        });

        const unfiled = byAlbum[UNFILED] || [];

        this.setData({
          loading: false,
          albums: albums,
          unfiledCount: unfiled.length,
          totalPhotos: photos.length,
        });
      } catch (error) {
        if (this._detached || seq !== this._refreshSeq) return;
        console.error('[album] 加载失败', error);
        this.setData({ loading: false });
        wx.showToast({ title: '加载失败，下拉重试', icon: 'none' });
      }
    },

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

    openCreate: function () {
      this.syncTabBar(true);
      motion.openSheet(this, 'naming', {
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
      motion.openSheet(this, 'naming', {
        nameMode: 'rename',
        nameValue: album.name,
        renameId: id,
      });
    },

    closeNaming: function () {
      this.syncTabBar(false);
      motion.closeSheet(this, 'naming', null, 260);
    },

    onNameInput: function (e) {
      this.setData({ nameValue: e.detail.value });
    },

    async saveName() {
      if (this._savingName) return;
      const name = String(this.data.nameValue || '').trim();
      if (name === '') return this.toast('请输入相册名称');

      this._savingName = true;
      wx.showLoading({ title: '保存中', mask: true });
      try {
        if (this.data.nameMode === 'rename') {
          await store.updateItem('album', this.data.renameId, { name: name });
        } else {
          const nextOrder = typeof this._maxOrder === 'number' ? this._maxOrder + 1 : this.data.albums.length;
          await store.addItem('album', {
            name: name,
            order: nextOrder,
          });
        }
        wx.hideLoading();
        this.syncTabBar(false);
        motion.closeSheet(this, 'naming', null, 260);
        this.refresh();
      } catch (error) {
        wx.hideLoading();
        console.error('[album] 保存相册失败', error);
        this.toast('保存失败');
      } finally {
        this._savingName = false;
      }
    },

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
            const photos = await store.fetchAll('photo');
            const inside = photos.filter(function (p) {
              return p.albumId === id;
            });
            for (let i = 0; i < inside.length; i += 5) {
              await Promise.all(inside.slice(i, i + 5).map(function (p) {
                return store.updateItem('photo', p._id, { albumId: '' });
              }));
            }
            await store.removeItem('album', id);
            wx.hideLoading();
            self.refresh();
          } catch (error) {
            wx.hideLoading();
            console.error('[album] 删除相册失败', error);
            self.toast('删除失败');
            self.refresh();
          }
        },
      });
    },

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
  },
});
