import { create } from 'zustand'
/** 未读数，由 features/messages 维护，侧栏只读 total */
export const useUnread = create<{ chat: number; reply: number; at: number; like: number; system: number; total: number }>(() => ({ chat: 0, reply: 0, at: 0, like: 0, system: 0, total: 0 }))
