import { isSyncRule } from '../../main/features/_block-sync'
import { A, api } from './api'

export interface DmRule { id: number; type: number; filter: string }
/** 账号里的弹幕屏蔽词。首页的屏蔽也借存在里面，那些不是给弹幕用的，不显示也不参与匹配 */
export const fetchDmRules = () => api.get<{ rule: DmRule[] | null }>(A + '/x/dm/filter/user').then((d) => (d?.rule ?? []).filter((r) => !isSyncRule(r)))
