import { useQuery } from '@tanstack/react-query'
import { A, api } from '@/lib/api'
import { img } from '@/lib/format'
import { openLink } from '@/lib/link'
import { tokenize, type Token } from './content'
import { useChat } from './chat'
import s from './messages.module.css'

export interface EmotePack { id: number; text: string; url: string; type: number; meta: { size: 1 | 2 }; emote: { id: number; text: string; url: string; meta: { size: 1 | 2 } }[] }
/** 用户自己的表情包；同时用来把文字里的 [xx] 换成图 */
export function useEmotes() {
  const { data } = useQuery({
    queryKey: ['messages', 'emotes'], staleTime: Infinity,
    queryFn: async () => {
      const packs: EmotePack[] = (await api.get(A + '/x/emote/user/panel/web', { business: 'reply' }))?.packages ?? []
      const map: Record<string, string> = {}
      for (const p of packs) if (p.type !== 4) for (const e of p.emote ?? []) map[e.text] = e.url
      return { packs, map }
    },
  })
  return data
}
export const Tokens = ({ list }: { list: Token[] }) => <>{list.map((t, i) => t.emote ? <img key={i} className={s.emote} src={img(t.emote, 24, 24)} alt={t.text} title={t.text} /> : t.url ? <a key={i} onClick={(e) => { e.stopPropagation(); void openLink(t.url!) }}>{t.text}</a> : t.text)}</>
export function Rich({ text }: { text: string }) {
  const a = useEmotes()?.map, b = useChat((x) => x.emotes)
  return <Tokens list={tokenize(text, { ...a, ...b })} />
}
