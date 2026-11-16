/**
 * 触感反馈。
 *
 * 微信的振动 API 在部分机型 / 设置下不可用，所以一律 try 包住，
 * 失败就静默 —— 振动是锦上添花，不能因为它报错打断主流程。
 */

/** 轻触（选择、切换这类小动作）。 */
function light() {
  try {
    if (wx.vibrateShort) wx.vibrateShort({ type: 'light' });
  } catch (e) {
    /* 不支持就算了 */
  }
}

/** 中等（删除确认、发送这类有后果的动作）。 */
function medium() {
  try {
    if (wx.vibrateShort) wx.vibrateShort({ type: 'medium' });
  } catch (e) {
    /* 同上 */
  }
}

module.exports = { light: light, medium: medium };
