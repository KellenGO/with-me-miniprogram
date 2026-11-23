/**
 * 兼容旧入口：足迹已并入统一手账页（pages/letter），按参数直接跳转。
 */
Page({
  data: {},
  onLoad(query) {
    const q = query || {};
    const target = q.id
      ? '/pages/letter/letter?id=' + encodeURIComponent(q.id) + (q.mode === 'edit' ? '&mode=edit' : '')
      : '/pages/letter/letter?mode=compose&kind=footprint';
    wx.redirectTo({ url: target });
  },
});
