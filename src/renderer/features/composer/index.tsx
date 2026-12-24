import { create } from 'zustand'

export interface Repost { id: string; author: string; text: string }
/** 弹窗状态，global.tsx 读它。seq 变化时重置表单 */
export const useComposer = create<{ open: boolean; seq: number; repost?: Repost }>(() => ({ open: false, seq: 0 }))
/** 打开发布动态弹窗；repost 有值时是转发。界面由 composer/global.tsx 提供。 */
export function openComposer(o: { repost?: Repost } = {}) { useComposer.setState((s) => ({ open: true, seq: s.seq + 1, repost: o.repost })) }
export default () => null
