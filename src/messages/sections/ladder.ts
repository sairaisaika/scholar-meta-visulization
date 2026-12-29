/**
 * 词典的一片——证据阶梯：五种视图的名字、降到下一级的原因、能不能合起来算的原因。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

export const view: LocalizedSection<'view'> = {
  zh: {
    forest: '森林图：每项研究一行，画出它的结果和大概的范围',
    estimates: '点估计图：只有每项研究的结果，没有范围，所以不合起来算',
    albatross: '信天翁图：从 p 值和人数大致看出效果有多大',
    direction: '效应方向图：每项研究偏向哪一边',
    gap_map: '证据与缺口图：有没有研究、有多少、是什么类型',
  },
  en: {
    forest: 'Forest plot: one line per study, showing its result and its likely range',
    estimates: 'Point-estimate plot: each study\'s result but no range, so nothing is combined',
    albatross: 'Albatross plot: roughly how big the effect is, read from p-values and the number of people',
    direction: 'Effect-direction plot: which way each study points',
    gap_map: 'Evidence and gap map: whether there are studies, how many, and what kind',
  },
}

export const downgrade: LocalizedSection<'downgrade'> = {
  zh: {
    no_effect_sizes: '没有一条记录给出「效果有多大」的数字。',
    no_variance: '有效果的数字，但没有给范围（置信区间）。',
    no_p_or_n: '知道偏向哪边，但缺准确的 p 值或人数。',
    no_direction: '连偏向哪边都不知道：只有作者说的「显著 / 不显著」，光数这个会误导人，不能算作把研究合起来看。',
    too_few: '记录太少，画出来会误导人。',
  },
  en: {
    no_effect_sizes: 'No record gives a number for how big the effect is.',
    no_variance: 'There are effect numbers, but no ranges (confidence intervals).',
    no_p_or_n: 'We know which way the studies point, but exact p-values or numbers of people are missing.',
    no_direction: 'We don\'t even know which way they point: only the authors\' "significant / not significant", and just counting those misleads, so it is not a way to combine studies.',
    too_few: 'Too few records; a chart would mislead.',
  },
}

export const pooling: LocalizedSection<'pooling'> = {
  zh: {
    ok: '可以合起来算。',
    mixed_metrics: '各研究量效果用的尺子不一样（或不知道用的什么尺子），不能合起来算。',
    too_few_studies: '能用的研究不到 5 项，不画合起来的菱形。',
    no_variance: '有研究没给范围（置信区间），不能合起来算。',
    not_applicable: '没有效果的数字，谈不上合起来算。',
    orientation_unclear: '「数字大是好事还是坏事」没写全或者写得互相矛盾，不能合起来算。',
    mixed_designs: '研究类型不一样（比如随机分组的和不随机的混在一起），不能合起来算。',
    community_numbers: '图里有社区抄录的数字，这张图不核对它们是不是同一结局、是否审核过、是否互相独立，所以不合起来算；能不能合以合成表为准。',
  },
  en: {
    ok: 'The studies can be combined.',
    mixed_metrics: 'The studies measure the effect with different yardsticks (or we don\'t know which), so they cannot be combined.',
    too_few_studies: 'Fewer than 5 usable studies, so no combined diamond is drawn.',
    no_variance: 'Some studies give no range (confidence interval), so they cannot be combined.',
    not_applicable: 'No effect numbers, so there is nothing to combine.',
    orientation_unclear: 'Whether a bigger number is good or bad is missing or contradictory, so the studies cannot be combined.',
    mixed_designs: 'The studies are of different kinds (for example randomised and non-randomised), so they cannot be combined.',
    community_numbers: 'This chart includes numbers transcribed by the community. It does not check whether they measure the same outcome, '
      + 'have been reviewed or are independent, so nothing is combined here; the synthesis table decides whether they can be.',
  },
}
