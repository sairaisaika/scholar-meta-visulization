/**
 * 分面、绑定与标签的「说的是哪个值」：不带值的认可算给谁，没有人带值表态时显示哪个值，结论指到哪一条断言。
 * 不管票怎么数、状态怎么定（community-decide.ts），也不管结果行（community-row.ts）。本文件不从入口导出，接入方不要依赖。
 */
import type { EvidenceAnnotation, EvidenceAnnotationKind } from './types'
import { actorKey, later } from './latest-per-actor'
import { isPerson, text, tierRank } from './community-shared'

/** 这一条自己写明的值：分面是值，绑定是主题编号（绑到「没有主题」是空串）；没写、或别的种类 ⇒ null */
function statedValue(a: EvidenceAnnotation): string | null {
  if (a.payload.kind === 'facet') return a.payload.value || null
  return a.payload.kind === 'binding' ? a.payload.topic?.id ?? '' : null
}
/** 票数最多的在前，同票按字母序（只管显示，不管通过不通过） */
const byVotes = (votes: ReadonlyMap<string, number>) => [...votes].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))
function tallyOf(values: Iterable<string>): Map<string, number> {
  const votes = new Map<string, number>()
  for (const v of values) votes.set(v, (votes.get(v) ?? 0) + 1)
  return votes
}

/**
 * 每条赞成算给哪个值（`ordered` 从早到晚、都够格表态）。写明了值的就是那个值；没写明的，算给它发出之前真人里单独领先的值——
 * 只看当时有人表态的最高一层（那一层说了算，页面上显示的就是它），每人取当时还站着的那一票。没有真人提过值时，几个模型说法一致才算给它。说不清的，自己提过值就保住自己那一票，否则为 null（不计票）。
 */
export function attributeClaims(ordered: readonly EvidenceAnnotation[]): Map<EvidenceAnnotation, string | null> {
  const claims = new Map<EvidenceAnnotation, string | null>()
  const people = new Map<string, { value: string; rank: number }>()
  const models = new Map<string, { value: string; rank: number }>()
  let personStated = false
  const leading = (): string | null => {
    if (people.size === 0) {
      const said = new Set([...models.values()].map((m) => m.value))
      return !personStated && said.size === 1 ? [...said][0]! : null
    }
    const top = Math.min(...[...people.values()].map((p) => p.rank))
    const [first, second] = byVotes(tallyOf([...people.values()].filter((p) => p.rank === top).map((p) => p.value)))
    return first && first[1] > (second?.[1] ?? 0) ? first[0] : null
  }
  for (const a of ordered) {
    const standing = isPerson(a) ? people : models
    const key = actorKey(a.by)
    if (a.op !== 'add' && a.op !== 'endorse') { standing.delete(key); continue }
    const stated = statedValue(a)
    const claim = stated ?? leading() ?? standing.get(key)?.value ?? null
    claims.set(a, claim)
    if (claim !== null) standing.set(key, { value: claim, rank: tierRank(a.by.tier) })
    if (stated !== null && isPerson(a)) personStated = true
  }
  return claims
}

/** 最高一层没有人支持任何值时显示哪个：提过值的真人里层级最高、那一层现在票最多的；没有真人提过，借模型最新一条的文字。 */
export function fallbackValue(ordered: readonly EvidenceAnnotation[], supporting: ReadonlyArray<{ a: EvidenceAnnotation; claim: string }>): string | null {
  const stated = ordered.filter((a) => a.op === 'add' && statedValue(a) !== null)
  const people = stated.filter(isPerson)
  if (people.length === 0) return stated.length > 0 ? statedValue(stated[stated.length - 1]!) : null
  const rank = Math.min(...people.map((a) => tierRank(a.by.tier)))
  const votes = new Map(people.filter((a) => tierRank(a.by.tier) === rank).map((a) => [statedValue(a)!, 0]))
  for (const { a, claim } of supporting) if (isPerson(a) && tierRank(a.by.tier) === rank) votes.set(claim, (votes.get(claim) ?? 0) + 1)
  return byVotes(votes)[0]![0]
}

/** 结论指到哪一条：内容种类与裁决种类相同（`value` 不为 null 时还要就是这个值）的提议里，支持者自己提的在前，再是别的真人，最后是模型；各取最新（别人与模型提的，写了出处的优先）。 */
export function proposalBehind(
  ordered: readonly EvidenceAnnotation[], kind: EvidenceAnnotationKind, value: string | null, supporters: ReadonlySet<string>,
): EvidenceAnnotation | null {
  // 别人提的里，分面写了出处的在前：不然编辑认可过的值，后来有人不写出处再提一遍，就会因为缺出处退回待定
  const sourced = (a: EvidenceAnnotation) => a.payload.kind !== 'facet' || text(a.payload.locator)
  const order = (a: EvidenceAnnotation) => (isPerson(a) && supporters.has(actorKey(a.by)) ? 0 : (isPerson(a) ? 1 : 3) + (sourced(a) ? 0 : 1))
  return ordered.filter((a) => a.op === 'add' && a.kind === kind && a.payload.kind === kind && (value === null || statedValue(a) === value))
    .sort((x, y) => order(x) - order(y) || (later(x, y) ? -1 : 1))[0] ?? null
}

/** 标签的写法：结论指到的那条里的；没有指到的，取真人最新一条带文字的提出或去掉，再没有才取模型的。 */
export function tagText(ordered: readonly EvidenceAnnotation[], effective: EvidenceAnnotation | null): string | null {
  const written = ordered.filter((a) => a.payload.kind === 'tag')
  const pick = effective ?? written.filter(isPerson).at(-1) ?? written.at(-1)
  return pick?.payload.kind === 'tag' ? pick.payload.tag : null
}
