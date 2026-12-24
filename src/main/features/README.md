每个文件是一个主进程功能模块，构建时自动收集（见 scripts/build.mjs），不用手动登记。

```ts
import type { Feature } from '../feature'
export default { name: 'feed', setup({ handle }) { handle('next', async (n: number) => ...) } } satisfies Feature
```
界面里用 `window.bili.invoke('feed:next', 20)` 调用；推送用 `emit('feed:xxx', ...)` 和 `window.bili.on('feed:xxx', cb)`。
