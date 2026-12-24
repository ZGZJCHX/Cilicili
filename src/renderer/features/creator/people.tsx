/** 画像三件套：性别、年龄、地区。稿件观众和粉丝共用 */
import { BarList, ShareBar } from '@/features/charts'
import type { Ages } from './data'
import { Panel } from './parts'
import s from './creator.module.css'

const AGE: [keyof Ages, string][] = [['age_one', '16 岁以下'], ['age_two', '16～25 岁'], ['age_three', '25～40 岁'], ['age_four', '40 岁以上']]
const part = (n: number, sum: number) => (sum ? Math.round((n / sum) * 100) + '%' : undefined)
export function People({ gender, age, area, tags, tagTitle, stack }: { /** 标签接在性别年龄下面，凑成两列 */ stack?: boolean; gender?: { male: number; female: number }; age?: Ages; area?: { location: string; count: number }[] | null; tags?: { tag_name: string; count: number }[] | null; tagTitle: string }) {
  const top = <T extends { count: number }>(l: T[] | null | undefined, n: number) => [...(l ?? [])].filter((x) => x.count > 0).sort((a, b) => b.count - a.count).slice(0, n)
  const places = top(area?.filter((x) => x.location !== '未知'), 8), placeSum = (area ?? []).reduce((a, x) => a + x.count, 0), ageSum = age ? AGE.reduce((a, [k]) => a + (age[k] ?? 0), 0) : 0
  const likes = top(tags, 16)
  const base = <Panel title="性别和年龄"><ShareBar parts={gender ? [{ label: '男', value: gender.male }, { label: '女', value: gender.female }] : []} /><div style={{ height: 20 }} />{ageSum > 0 && <BarList rows={AGE.map(([k, label]) => ({ label, value: age![k], hint: part(age![k], ageSum) }))} />}</Panel>
  const tagPanel = <Panel title={tagTitle}>{likes.length ? <ul className="viz-tags">{likes.map((t) => <li key={t.tag_name}>{t.tag_name}</li>)}</ul> : <BarList rows={[]} />}</Panel>
  return <>
    {stack ? <div className={s.stack}>{base}{tagPanel}</div> : base}
    <Panel title="地区"><BarList rows={places.map((x) => ({ label: x.location, value: x.count, hint: part(x.count, placeSum) }))} /></Panel>
    {!stack && tagPanel}
  </>
}
