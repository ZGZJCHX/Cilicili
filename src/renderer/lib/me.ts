import { useQuery } from '@tanstack/react-query'
import { A, api } from './api'
import { queryClient } from './query'
export interface Me { isLogin: boolean; mid: number; uname: string; face: string; money: number; vipStatus: number; vipType: number; level_info: { current_level: number; current_min: number; current_exp: number; next_exp: number | string } }
const load = () => window.bili.request({ url: A + '/x/web-interface/nav' }).then((r) => { if (r.error) throw new Error(r.error); const d = (r.body as any)?.data; return (d?.isLogin ? d : { isLogin: false, mid: 0 }) as Me })
/** 当前登录用户。me 为 undefined 表示还在加载 */
export const useMe = () => useQuery({ queryKey: ['me'], queryFn: load, staleTime: 10 * 60e3 }).data
export const getMe = () => queryClient.fetchQuery({ queryKey: ['me'], queryFn: load, staleTime: 10 * 60e3 })
window.bili.on('auth:changed', () => queryClient.resetQueries())
