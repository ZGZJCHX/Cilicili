/** 页面登记表。每个功能在 features/<名>/index.tsx 默认导出页面组件，接收路由参数作为 props。 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import type { RouteName, Routes } from '@/lib/types'
const mods = import.meta.glob<{ default: ComponentType<any> }>('../features/*/index.tsx')
const page = (dir: string): LazyExoticComponent<ComponentType<any>> => lazy(mods[`../features/${dir}/index.tsx`] ?? (async () => ({ default: () => <div style={{ padding: 48 }}>页面开发中：{dir}</div> })))
export const PAGES: { [K in RouteName]: LazyExoticComponent<ComponentType<Routes[K]>> } = {
  home: page('home'), following: page('following'), bangumi: page('bangumi'), live: page('live'), library: page('library'), creator: page('creator'), messages: page('messages'), search: page('search'),
  video: page('video'), season: page('season'), room: page('room'), space: page('space'), dynamic: page('dynamic'), article: page('article'), settings: page('settings'), web: page('web'),
}
/** 可选的全局挂件：features/<名>/global.tsx 默认导出，常驻在应用里（播放器小窗、消息推送、登录框等） */
export const GLOBALS = Object.values(import.meta.glob<{ default: ComponentType }>('../features/*/global.tsx', { eager: true })).map((m) => m.default)
