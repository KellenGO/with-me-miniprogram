/**
 * 小程序入口。
 *
 * 启动时只注册云开发（wx.cloud.init）。
 * 「云到底能不能用」要等第一次真正读写时才知道 —— 见 utils/store.js 的说明。
 * 所以 globalData.cloudReady 是异步填上的。
 */

const store = require('./utils/store.js');

App({
  globalData: {
    /** 小屋资料（两个人昵称、在一起的日子、状态） */
    profile: null,
    /** 云是否真的可用；探测完才是 true */
    cloudReady: false,
    /** 探测完成了没 */
    modeChecked: false,
  },

  onLaunch: function () {
    try {
      store.initCloud();
    } catch (error) {
      console.error('[app] 云开发注册异常', error);
    }

    // 异步探测一次，结果写进 globalData 供「我的」页显示
    const self = this;
    store
      .ensureMode()
      .then(function (ok) {
        self.globalData.cloudReady = ok;
        self.globalData.modeChecked = true;
        if (!ok) {
          console.warn('[app] 云开发未接通，数据存在这台手机上');
        }
      })
      .catch(function (error) {
        console.error('[app] 模式探测失败', error);
        self.globalData.cloudReady = false;
        self.globalData.modeChecked = true;
      });
  },
});
