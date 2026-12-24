import { Page } from '@/ui'
import { queryClient } from '@/lib/query'
import { Comments } from './Comments'
import { Danmaku } from './Danmaku'

const refresh = (what: string) => () => void queryClient.resetQueries({ queryKey: ['cc', what] })
export function CommentsTab({ bvid }: { bvid?: string }) { return <Page onRefresh={refresh('replies')}><Comments bvid={bvid} /></Page> }
export function DanmakuTab({ bvid }: { bvid?: string }) { return <Page onRefresh={refresh('dm')}><Danmaku bvid={bvid} /></Page> }
