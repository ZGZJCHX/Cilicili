import { create } from 'zustand'
/** 看图器状态。界面在 global.tsx */
export const useViewer = create<{ urls: string[]; index: number }>(() => ({ urls: [], index: 0 }))
/** 全屏看图：缩放、拖动、左右切换、复制、另存。界面由 viewer/global.tsx 提供。 */
export function openImages(urls: string[], index = 0) {
  const list = urls.filter(Boolean).map((u) => (u.startsWith('//') ? 'https:' + u : u.replace(/^http:/, 'https:')))
  if (list.length) useViewer.setState({ urls: list, index: Math.max(0, Math.min(list.length - 1, index)) })
}
