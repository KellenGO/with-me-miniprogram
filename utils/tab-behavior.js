/**
 * 五个主标签组件的公共 Behavior：
 * - 统一的配色、皮肤、图标色和 active 属性
 * - 统一的弹窗通知（隐藏底部导航并锁住外层 swiper）
 * - 统一的下拉刷新与点击当前标签回顶
 */

const theme = require('./theme.js');
const keyboard = require('./keyboard.js');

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
    keyboardHeight: 0,
    kbScrollTarget: '',
  },

  lifetimes: {
    detached: function () {
      keyboard.cleanup(this);
    },
  },

  pageLifetimes: {
    hide: function () {
      keyboard.reset(this);
    },
  },

  methods: {
    noop: function () {},

    onKbFocus: function (e) {
      keyboard.handleFocus(this, e);
    },

    onKbBlur: function (e) {
      keyboard.handleBlur(this, e);
    },

    onKbHeightChange: function (e) {
      keyboard.handleHeightChange(this, e);
    },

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
      Promise.resolve()
        .then(function () {
          return typeof self.refresh === 'function' ? self.refresh() : null;
        })
        .catch(function () {})
        .then(function () {
          self.setData({ refreshing: false });
        });
    },
  },
});
