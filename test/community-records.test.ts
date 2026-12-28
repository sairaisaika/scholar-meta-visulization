/**
 * 特征测试（只钉现状，不带场景标记）：社区记录的两条共用规则 `src/community-records.ts` 的直接测试——
 * 「社区作品行怎样变成记录」与「外部示例里同一篇怎样去重」。以前只经过服务层与合并入口间接测到。
 */
import { communityRecordsFromRows, dropExternalDuplicates } from '../src/community-records'
import { record } from './fixtures'

const SOURCE = { label: 'Community annotations', license: 'CC0-1.0', retrieved_at: '2026-10-01T00:00:00.000Z' }
const row = (id: string, tags: string[], over: Record<string, unknown> = {}) => ({ id, title: `T ${id}`, tags, ...over })

describe('特征：communityRecordsFromRows', () => {
  it('验形与站内文章同一套，来源记为 community；出处取传进来的三样', () => {
    const r = communityRecordsFromRows([row('doi:10.1000/w1', ['ADHD'], { doi: '10.1000/W1', year: 2020 })], SOURCE, null)
    expect(r.issues).toBe(0)
    expect(r.aliases).toEqual([])
    expect(r.records).toHaveLength(1)
    expect(r.records[0]).toMatchObject({
      id: 'community:doi:10.1000/w1', source: 'community', external_id: 'doi:10.1000/w1', doi: 'https://doi.org/10.1000/w1', tags: ['ADHD'],
      provenance: { source_label: 'Community annotations', license: 'CC0-1.0', retrieved_at: '2026-10-01T00:00:00.000Z' },
    })
  })

  it('issues 数的是「有问题的行」，不是问题条数；整条丢掉的行也算一行', () => {
    const r = communityRecordsFromRows([row('a', ['x'], { year: 'abc', url: 'javascript:x' }), { title: 'no id' }, null, row('b', ['x'])], SOURCE, null)
    expect(r.records.map((x) => x.id)).toEqual(['community:a', 'community:b'])
    expect(r.issues).toBe(3)
  })

  it('标签筛选：给了键就只留带其中任何一个的（按归一后的键比）；null ⇒ 不筛；空清单 ⇒ 一条不留', () => {
    const rows = [row('a', ['ADHD', 'Sleep']), row('b', ['ａｄｈｄ']), row('c', ['Diet']), row('d', [])]
    const ids = (keys: readonly string[] | null) => communityRecordsFromRows(rows, SOURCE, keys).records.map((x) => x.external_id)
    expect(ids(null)).toEqual(['a', 'b', 'c', 'd'])
    expect(ids(['adhd'])).toEqual(['a', 'b'])
    expect(ids(['diet', 'sleep'])).toEqual(['a', 'c'])
    expect(ids(['ADHD'])).toEqual([]) // 传进来的得是已经归一的键
    expect(ids([])).toEqual([])
  })

  it('别名：只收变成了记录的行的；只认 openalex:W… 与 doi:…（各自归一），别的写法不参与；去重、按出现的先后', () => {
    const rows = [
      row('a', ['adhd'], { aliases: ['openalex:W123', 'OPENALEX:w123', 'doi:10.1000/ABC', 'DOI:https://doi.org/10.1000/abc', 'pmid:1', 'W999', 'doi:nope', 7, null, ' openalex:W5 '] }),
      row('b', ['diet'], { aliases: ['openalex:W200'] }), // 被标签筛掉
      { id: 'c', aliases: ['openalex:W300'] }, // 没标题，没通过验形
      row('d', ['adhd'], { aliases: 'openalex:W400' }), // 不是数组
      { ...row('7', ['adhd'], { aliases: ['openalex:W500'] }), id: 7 }, // 数字编号也认
      'not a row',
    ]
    const r = communityRecordsFromRows(rows, SOURCE, ['adhd'])
    expect(r.records.map((x) => x.id)).toEqual(['community:a', 'community:d', 'community:7'])
    expect(r.aliases).toEqual(['openalex:w123', 'doi:10.1000/abc', 'openalex:w5', 'openalex:w500'])
  })
})

describe('特征：dropExternalDuplicates', () => {
  // @spec SMV-HOST-022
  it('社区记录的主键就是 DOI、doi 一栏空着：从编号里认，写法不同也认', () => {
    const outside = (id: string, doi: string) => record({ id: `openalex:${id}`, external_id: id, doi })
    const external = [outside('W1', 'https://doi.org/10.1000/A'), outside('W2', '10.1000/b'), outside('W3', '10.1000/ab')]
    const ours = (id: string) => record({ id: `community:${id}`, source: 'community', external_id: id, doi: null })
    expect(dropExternalDuplicates(external, [ours('doi:10.1000/a')]).map((r) => r.id)).toEqual(['openalex:W2', 'openalex:W3'])
    expect(dropExternalDuplicates(external, [ours('DOI:https://doi.org/10.1000/B')]).map((r) => r.id)).toEqual(['openalex:W1', 'openalex:W3'])
    expect(dropExternalDuplicates(external, [ours('doi:nope'), ours('pmid:1')])).toHaveLength(3)
  })

  const ext = (id: string, doi: string | null = null) => record({ id, external_id: id.replace(/^openalex:/, ''), doi })
  const com = (id: string, doi: string | null = null) => record({ id: `community:${id}`, source: 'community', external_id: id, doi })

  it('没有社区记录 ⇒ 外部示例原样（一份拷贝）；传了别名也不用', () => {
    const external = [ext('openalex:W1')]
    const out = dropExternalDuplicates(external, [], ['openalex:w1'])
    expect(out).toEqual(external)
    expect(out).not.toBe(external)
  })

  it('同 DOI（两边都归一）或同 OpenAlex 编号（社区记录的主键里、或别名里）⇒ 丢外部那条，留下的次序不变', () => {
    const external = [
      ext('openalex:W1', 'https://doi.org/10.1000/A'), ext('openalex:W2'), ext('openalex:W3', '10.1000/c'), ext('openalex:W4'), ext('openalex:W5', '10.1000/e'), ext('openalex:W6'),
    ]
    const community = [com('doi:10.1000/a', '10.1000/a'), com('openalex:W2'), com('pmid:9', 'DOI:10.1000/C'), com('openalex:w4/o1')]
    expect(dropExternalDuplicates(external, community).map((r) => r.id)).toEqual(['openalex:W5', 'openalex:W6'])
    expect(dropExternalDuplicates(external, community, ['doi:10.1000/e', 'openalex:w6']).map((r) => r.id)).toEqual([])
  })

  it('比的是什么：社区记录的 DOI 字段、主键里的 openalex 编号或 DOI；别名要已经归一', () => {
    const external = [ext('openalex:W1', '10.1000/a'), ext('openalex:W2')]
    expect(dropExternalDuplicates(external, [com('doi:10.1000/a')]).map((r) => r.id)).toEqual(['openalex:W2'])
    // 别名没归一（大写的 W、带前缀的 DOI）⇒ 对不上
    expect(dropExternalDuplicates(external, [com('x')], ['openalex:W2', 'doi:https://doi.org/10.1000/a']).map((r) => r.id)).toEqual(['openalex:W1', 'openalex:W2'])
    expect(dropExternalDuplicates(external, [com('x')], ['openalex:w2', 'doi:10.1000/a'])).toEqual([])
    // 外部记录的 id 整个转小写去比：别名里放别的来源的 id 也能丢
    expect(dropExternalDuplicates([ext('crossref:ABC')], [com('x')], ['crossref:abc'])).toEqual([])
  })
})
