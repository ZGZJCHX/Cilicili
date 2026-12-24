import { Page } from '@/ui'
import { queryClient } from '@/lib/query'
import { Following } from './Following'
import { Timeline } from './Timeline'
import { Catalog } from './Catalog'

// 侧栏的"追番"已经说明了这是哪一页，页面里不再放大标题
const refresh = () => {
  void queryClient.invalidateQueries({ queryKey: ['pgc-follow'] })
  void queryClient.invalidateQueries({ queryKey: ['pgc-timeline'] })
  void queryClient.resetQueries({ queryKey: ['pgc-index'] })
}

export default function BangumiPage() {
  return <Page onRefresh={refresh}><div data-pgc>
    <Following />
    <Timeline />
    <Catalog />
  </div></Page>
}
