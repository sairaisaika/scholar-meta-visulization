/**
 * 模板句的一片——阶梯差距上的句子：现在能画哪一级、算上草稿以后、再好一级还缺什么、离合并还差什么。
 * 中文在上、英文紧跟在下；句子在整本词典里的先后次序由 ../builtin.ts 按片拼回，片内的次序就是这里写的次序。
 */
import type { LocalizedText } from '../catalog'

type LadderCurrentTextKey = 'ladder_current'
export const ladderCurrentText: LocalizedText<LadderCurrentTextKey> = {
  zh: {
    ladder_current: '现在能画的最好的图：{view}（{total} 条里 {usable} 条能用）',
  },
  en: {
    ladder_current: 'Best chart for now: {view} ({usable} of {total} usable)',
  },
}

type LadderGapTextKey =
  | 'ladder_with_draft' | 'ladder_next' | 'ladder_missing' | 'ladder_top' | 'ladder_pooling_need' | 'ladder_pooling_blocked'
  | 'ladder_pooling_ok'
export const ladderGapText: LocalizedText<LadderGapTextKey> = {
  zh: {
    ladder_with_draft: '算上这篇以后：{view}',
    ladder_next: '再好一级的图是{view}。给缺得最少的几条记录补齐（几样要补在同一条记录上，现有的不够就新加）：',
    ladder_missing: '{field} {count} 条',
    ladder_top: '已经是最好的一种图了。',
    ladder_pooling_need: '要画合起来的菱形，用同一种尺子、带范围的研究还差 {need} 项（现在 {studies} 项）；之后还要确认它们量的是同一样东西、比的是同一个对象、彼此独立，并且审核过。',
    ladder_pooling_blocked: '现在不能合起来算：{reason}',
    ladder_pooling_ok: '数字这边够了（{studies} 项）；合起来之前还要确认它们量的是同一样东西、比的是同一个对象、彼此独立，并且审核过。',
  },
  en: {
    ladder_with_draft: 'Once this paper counts: {view}',
    ladder_next: 'The next better chart is {view}. Complete the records that lack the fewest items (all items on the same record; add a new record if there are too few): ',
    ladder_missing: '{field} on {count}',
    ladder_top: 'Already the best kind of chart.',
    ladder_pooling_need: 'For a combined diamond, {need} more studies using the same yardstick and giving a range are needed ({studies} now); after that they must also measure the same thing, compare against the same thing, be independent of each other, and be reviewed.',
    ladder_pooling_blocked: 'The studies cannot be combined now: {reason}',
    ladder_pooling_ok: 'The numbers are there ({studies} studies); before combining, they must also measure the same thing, compare against the same thing, be independent of each other, and be reviewed.',
  },
}
