/** 点亮时图标从 .8 弹到 1，只播一次。用 WAAPI：页面隐藏再显示时不会像 CSS 动画那样重播 */
export function bounce(btn: Element | null | undefined) {
  if (!btn || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  btn.querySelector('svg')?.animate([{ scale: '.8' }, { scale: '1' }], { duration: 160, easing: 'cubic-bezier(.2, .8, .2, 1)' })
}
