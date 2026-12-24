/**
 * 拆账本门面与研究框架之前补的特征测试：每一条在没拆的代码上就绿，拆的时候漏传一个中间值就红。
 * 只从主入口引，不管内部分成几个文件；完整的规则用例在 `test/ledger.test.ts` 与 `test/frames.test.ts`。
 */
import { alignStudyFramePool, alignStudyFrames, createMemoryTagLedgerStore, createTagLedger, studyFrameOf } from '../src/index'
import type { EvidenceConcept, EvidenceTagActor, LedgerPolicy } from '../src/index'

describe('账本门面：每个操作都用上策略与该看的那篇作品', () => {
  const person = (id: string, tier: EvidenceTagActor['tier']): EvidenceTagActor => ({ kind: 'person', id, tier })
  const model: EvidenceTagActor = { kind: 'model', id: 'm', tier: 'model' }
  const W = 'doi:10.1000/w'
  const ledgerWith = (policy?: Partial<LedgerPolicy> | (() => Partial<LedgerPolicy>)) => {
    let id = 0
    let t = 0
    return createTagLedger({
      store: createMemoryTagLedgerStore(), newId: () => `n${++id}`, now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, ++t)), ...(policy ? { policy } : {}),
    })
  }

  it('读一篇与读一批都按现取的策略裁决：置信门槛提高后，模型的旧结论不再算', async () => {
    let min = 0.5
    const ledger = ledgerWith(() => ({ modelMinConfidence: min }))
    await ledger.assert(W, [{ op: 'add', tag: 'adhd', confidence: 0.6 }], model)
    expect((await ledger.workTags(W)).map((t) => t.state)).toEqual(['present'])
    expect((await ledger.forWorks([W])).get(W)!.map((t) => t.state)).toEqual(['present'])
    min = 0.9
    expect(await ledger.workTags(W)).toEqual([])
    expect((await ledger.forWorks([W])).get(W)).toEqual([])
  })

  it('写入闸按接入方排的层级：把贡献者排在编辑前面，贡献者就能直接推翻编辑', async () => {
    const against = async (policy?: Partial<LedgerPolicy>) => {
      const ledger = ledgerWith(policy)
      await ledger.assert(W, [{ op: 'add', tag: 'adhd' }], person('ed', 'editor'))
      return (await ledger.assert(W, [{ op: 'remove', tag: 'adhd' }], person('c', 'contributor'))).refused
    }
    expect(await against()).toEqual([{ tag: 'adhd', refusal: 'needs_change_request' }])
    expect(await against({ tierOrder: ['maintainer', 'contributor', 'editor', 'model'] })).toEqual([])
  })

  it('审核看的是申请所涉那篇的现行结论：维护者定的，编辑审不了；说明写进申请与断言', async () => {
    const ledger = ledgerWith()
    await ledger.assert(W, [{ op: 'add', tag: 'adhd' }], person('mt', 'maintainer'))
    const asked = await ledger.requestChange(W, [{ op: 'remove', tag: 'adhd' }], person('c', 'contributor'), 'why')
    if (!asked.ok) throw new Error(asked.refusal)
    // 编号用接入方给的函数生成：断言一条、申请一条
    expect(asked.value.id).toBe('n2')
    expect(await ledger.decide(asked.value.id, 'accept', person('ed', 'editor'))).toEqual({ ok: false, refusal: 'insufficient_tier' })
    const decided = await ledger.decide(asked.value.id, 'accept', person('mt2', 'maintainer'), 'checked')
    if (!decided.ok) throw new Error(decided.refusal)
    expect([decided.value.request.decision_note, decided.value.assertions.map((a) => a.note)]).toEqual(['checked', ['checked']])
    expect((await ledger.workTags(W)).map((t) => t.state)).toEqual(['absent'])
  })

  it('按作品列开着的申请：审过的、撤回的不在里面', async () => {
    const ledger = ledgerWith()
    const ask = async (tag: string) => {
      const r = await ledger.requestChange(W, [{ op: 'add', tag }], person('c', 'contributor'), 'why')
      if (!r.ok) throw new Error(r.refusal)
      return r.value.id
    }
    const [open, rejected, withdrawn] = [await ask('a'), await ask('b'), await ask('c')]
    await ledger.decide(rejected, 'reject', person('ed', 'editor'))
    await ledger.withdraw(withdrawn, person('c', 'contributor'))
    expect((await ledger.openRequests(W)).map((r) => r.id)).toEqual([open])
  })

  it('模型的建议按调用方给的层级写入；没给才算模型那一级', async () => {
    const tierOf = async (tier?: EvidenceTagActor['tier']) => {
      const { written } = await ledgerWith().submitSuggestions(
        W, [{ tag_key: 'adhd', label: 'ADHD', confidence: 0.9, rationale: null }], { id: 'm', version: '1', ...(tier ? { tier } : {}) })
      return written.map((a) => a.by.tier)
    }
    expect(await tierOf('editor')).toEqual(['editor'])
    expect(await tierOf()).toEqual(['model'])
  })

  it('同一次写入里重复的标签只留最后一条，先后也按最后一次出现的位置排', async () => {
    const { written } = await ledgerWith().assert(
      W, [{ op: 'add', tag: 'a' }, { op: 'add', tag: 'b' }, { op: 'remove', tag: 'a' }], person('ed', 'editor'))
    expect(written.map((a) => [a.tag_key, a.op])).toEqual([['b', 'add'], ['a', 'remove']])
  })
})

describe('研究框架：分圈的三个条件各自少一半就不算', () => {
  const concept = (id: string, facet: EvidenceConcept['facet'], broader: string[] = []): EvidenceConcept => (
    { id, facet, label: { en: id }, aliases: [], broader, status: 'active' })
  const CONCEPTS = [
    concept('stimulants', 'intervention'), concept('mph', 'intervention', ['stimulants']), concept('amp', 'intervention', ['stimulants']),
    concept('placebo', 'comparison'), concept('children', 'population'),
  ]
  const frame = (work_id: string, tags: string[], topic_ids: string[] = []) =>
    studyFrameOf({ work_id, tags: tags.map((label) => ({ label, source: 'model' as const })), topic_ids }, CONCEPTS)
  /** 两篇之间算成哪一圈；逐篇与整池两条路都算，要一致 */
  const ring = (a: ReturnType<typeof frame>, b: ReturnType<typeof frame>) => {
    const one = alignStudyFrames(a, [a, b], CONCEPTS).neighbors.map((n) => n.ring)
    expect(alignStudyFramePool([a, b], CONCEPTS)[0]!.neighbors.map((n) => n.ring)).toEqual(one)
    return one[0] ?? null
  }

  it('干预与结局都不知道：研究对象与对照都一样也只算相关', () => {
    expect(ring(frame('doi:a', ['children', 'placebo']), frame('doi:b', ['children', 'placebo']))).toBe('related')
    expect(ring(frame('doi:a', ['children', 'mph']), frame('doi:b', ['children', 'amp']))).toBe('near')
  })

  it('说得清的内容组只有一个、而且只对到同一个上位：哪一圈都不进（不知道的组不凑数）', () => {
    expect(ring(frame('doi:a', ['mph']), frame('doi:b', ['amp']))).toBeNull()
  })

  it('共享的标签够多、却没有共享的主题：不算相关', () => {
    expect(ring(frame('doi:a', ['x', 'y'], ['T1']), frame('doi:b', ['x', 'y'], ['T2']))).toBeNull()
    expect(ring(frame('doi:a', ['x', 'y'], ['T1']), frame('doi:b', ['x', 'y'], ['T1']))).toBe('related')
  })
})

describe('研究框架：对上的概念怎么取名', () => {
  it('概念的名字英文优先，不看词表里哪种语言写在前面', () => {
    const concept = (id: string, facet: EvidenceConcept['facet'], label: Record<string, string>): EvidenceConcept => (
      { id, facet, label, aliases: [], broader: [], status: 'active' })
    const zhFirst = [concept('mph', 'intervention', { zh: '哌甲酯', en: 'Methylphenidate' }), concept('children', 'population', { en: 'children' })]
    const of = (work_id: string) => studyFrameOf({ work_id, tags: ['Methylphenidate', 'children'].map((label) => ({ label, source: 'model' as const })), topic_ids: [] }, zhFirst)
    const [a, b] = [of('doi:a'), of('doi:b')]
    const via = alignStudyFrames(a, [a, b], zhFirst).neighbors[0]!.slots.flatMap((s) => s.via)
    expect(via.find((t) => t.key === 'mph')).toEqual({ key: 'mph', label: 'Methylphenidate', labels: { zh: '哌甲酯', en: 'Methylphenidate' } })
  })
})
