/**
 * 「每人只算最新一条」的规则：表态的人怎么认成同一个、同一个人的两条谁更晚、怎么留下更晚的那条。标签账本与社区裁决都用这一份。
 * 不管哪些表态算数、怎么按层级或比例裁决——那些在 `ledger.ts` 与 `community-decide.ts`。本文件不从入口导出，接入方不要依赖。
 */

/** 表态的人拼成一个键：种类加编号。同编号的人与模型是两个；层级不进键（同一个人升了层级还是他）。 */
export const actorKey = (by: { kind: string; id: string }) => `${by.kind}:${by.id}`

/** `a` 是不是比 `b` 晚：先比时刻；同一时刻比编号（都按字符串比）。 */
export const later = (a: { at: string; id: string }, b: { at: string; id: string }) => a.at > b.at || (a.at === b.at && a.id > b.id)

/** 把一条记进「各键的最新一条」：这个键还没有，或这一条比已有的晚，才换上。 */
export function keepLatest<T extends { at: string; id: string }>(latest: Map<string, T>, key: string, item: T): void {
  const prev = latest.get(key)
  if (!prev || later(item, prev)) latest.set(key, item)
}
