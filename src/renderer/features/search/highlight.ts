/** 用 CSS Custom Highlight 给命中词上色：不改文字节点，公共的视频卡片也能直接用 */
import { useEffect, type RefObject } from 'react'

export function useHighlight(root: RefObject<HTMLElement | null>, words: string[]) {
  const key = words.join('\n')
  useEffect(() => {
    const el = root.current
    if (!el || !key || !CSS.highlights) return
    const list = key.split('\n').filter(Boolean).sort((a, b) => b.length - a.length)
    const paint = () => {
      const ranges: Range[] = []
      for (const node of el.querySelectorAll('h3, [data-hl]')) {
        const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
        for (let t = walk.nextNode(); t; t = walk.nextNode()) {
          const low = t.nodeValue!.toLowerCase()
          for (const w of list) for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) {
            const r = new Range(); r.setStart(t, i); r.setEnd(t, i + w.length); ranges.push(r)
          }
        }
      }
      CSS.highlights.set('search-hit', new Highlight(...ranges))
    }
    paint()
    const mo = new MutationObserver(paint)
    mo.observe(el, { childList: true, subtree: true, characterData: true })
    return () => { mo.disconnect(); CSS.highlights.delete('search-hit') }
  }, [key])
}
