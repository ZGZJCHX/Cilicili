/** 内嵌官方页面时藏掉的东西：顶栏、广告、下载和大会员推广 */
export const HIDE_CSS = `
.bili-header, .bili-header__bar, #bili-header-container, #biliMainHeader, #internationalHeader, .international-header, .z-top-container, .link-navbar, .m-navbar,
.ad-report, .ad-floor-cover, .adblock-tips, #slide_ad, .slide-ad-exp, .video-card-ad-small, .video-page-special-card-small, .video-page-game-card-small, .activity-m-v1, #activity_vote, .pop-live-small-mode,
.bili-video-card:has(.bili-video-card__info--ad), .feed-card:has(.bili-video-card__info--ad),
.bili-mini-mask, .login-panel-popover, .bpx-player-toast-wrap .bpx-player-toast-login, .fixed-app-download, .open-app, .m-open-app, .launch-app-btn, .login-tip, .lt-row, .vip-wrap, .vip-login-tip, .palette-button-wrap, .bili-footer, .international-footer
{ display: none !important; }
`
