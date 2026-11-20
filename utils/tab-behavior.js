/**
 * 五个主标签组件的公共 Behavior：
 * - 统一的配色、皮肤、图标色和 active 属性
 * - 统一的弹窗通知（隐藏底部导航并锁住外层 swiper）
 * - 统一的下拉刷新与点击当前标签回顶
 */

const theme = require('./theme.js');

module.exports = Behavior({
  properties: {
    active: { type: Boolean, value: false },
    themeStyle: { type: String, value: '' },
    skinKey: { type: String, value: theme.DEFAULT_SKIN },
    conceptLayout: { type: Boolean, value: false },
    myTint: { type: String, value: 'oat' },
    taTint: { type: String, value: 'rose' },
  },

  data: {
    refreshing: false,
    scrollTop: 0,
  },

  methods: {
    noop: function () {},

    syncTabBar: function (hidden) {
      if (typeof this.triggerEvent === 'function') {
        this.triggerEvent('modalchange', { open: Boolean(hidden) });
      }
    },

    scrollToTop: function () {
      const self = this;
      this.setData({ scrollTop: 1 }, function () {
        self.setData({ scrollTop: 0 });
      });
    },

    onPullRefresh: function () {
      const self = this;
      this.setData({ refreshing: true });
      Promise.resolve(typeof this.refresh === 'function' ? this.refresh() : null)
        .catch(function () {})
        .then(function () {
          self.setData({ refreshing: false });
        });
    },
  },
});
