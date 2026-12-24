/** 需要真实接口样本（fixtures/）的测试。样本含账号数据，不随仓库发布；没有时跳过，不算失败 */
import nodeTest from 'node:test'
export const sampleTest = (name: string, fn: () => unknown) => nodeTest(name, async (t) => {
  try { await fn() } catch (e: any) { if (e?.code === 'ENOENT' && /fixtures/.test(e.path ?? '')) t.skip('没有 fixtures 样本'); else throw e }
})
