/**
 * 波纹反馈：点哪里，波纹就从哪里扩散。
 *
 * 「跟手」的意思是波纹原点在手指落下的位置，而不是永远在元素中心 ——
 * 后者看起来像固定的装饰动画，前者才像"我按了这里"。
 *
 * 用法（页面里）：
 *   <view class="ripple-host" bindtap="..." bindtouchstart="onRipple">
 *
 * 实现说明：
 * 小程序没有 DOM 操作，所以波纹靠 setData 驱动。
 * 每次触摸记录 { x, y, key }，渲染一个绝对定位的圆，
 * 动画跑完再把 key 清掉。用 key 做 wx:key，同一位置连点也能重新触发动画。
 */

const MAX_RIPPLES = 4;
let _rippleSeq = 0;

/**
 * 造一组可以挂到 setData 上的波纹数据。
 *
 * @param {object} e 触摸事件
 * @param {number} [size] 波纹直径（rpx）
 * @returns {{x:number, y:number, key:number, style:string}|null}
 */
function makeRipple(e, size) {
  const touch =
    (e && e.touches && e.touches[0]) ||
    (e && e.changedTouches && e.changedTouches[0]);
  if (!touch) return null;

  // offsetX/offsetY 是相对被点元素的坐标，小程序触摸事件里有
  const x = Number(touch.offsetX !== undefined ? touch.offsetX : touch.clientX) || 0;
  const y = Number(touch.offsetY !== undefined ? touch.offsetY : touch.clientY) || 0;

  const d = size || 0;
  const half = d / 2;
  const left = x - half;
  const top = y - half;
  _rippleSeq += 1;

  return {
    x: x,
    y: y,
    key: _rippleSeq,
    // 用内联样式定位，比生成一堆 class 省事
    style:
      'left:' + left + 'rpx;top:' + top + 'rpx;' +
      (d ? 'width:' + d + 'rpx;height:' + d + 'rpx;' : ''),
  };
}

/**
 * 把新波纹塞进列表，并限制数量（避免连点堆一堆）。
 *
 * @param {Array} list 现有波纹
 * @param {object} ripple
 */
function pushRipple(list, ripple) {
  if (!ripple) return list || [];
  const next = (list || []).concat([ripple]);
  return next.length > MAX_RIPPLES ? next.slice(-MAX_RIPPLES) : next;
}

module.exports = {
  makeRipple: makeRipple,
  pushRipple: pushRipple,
  MAX_RIPPLES: MAX_RIPPLES,
};
