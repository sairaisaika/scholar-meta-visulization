/**
 * 词典的一片——研究框架：槽名、三圈、一个槽对得怎么样、设计槽对得怎么样、提示。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

export const frameSlot: LocalizedSection<'frameSlot'> = {
  zh: { subject: '研究对象', intervention: '干预 / 暴露', comparison: '对照', outcome: '结局', design: '研究设计' },
  en: { subject: 'Participants', intervention: 'Intervention / exposure', comparison: 'Comparison', outcome: 'Outcome', design: 'Study design' },
}

export const frameRing: LocalizedSection<'frameRing'> = {
  zh: {
    core: { label: '核心', help: '研究的干预或暴露、量的结局都完全一样，其他知道的也都一样：在做同一件事的研究' },
    near: { label: '相近', help: '知道的几样都至少是同一大类（比如同一类药、同一类结局）' },
    related: { label: '相关', help: '只是主题或标签有重合：可以顺便看看，不画进图' },
  },
  en: {
    core: { label: 'Core', help: 'Same intervention or exposure and same outcome, and everything else we know matches: studies doing the same thing' },
    near: { label: 'Near', help: 'Everything we know is at least in the same broad group (e.g. the same kind of drug or outcome)' },
    related: { label: 'Related', help: 'Only shares topics or tags: worth a look, not charted' },
  },
}

export const frameMatch: LocalizedSection<'frameMatch'> = {
  zh: { exact: '一样', broader: '同一个上位', none: '不一样', unknown: '有一边不知道', common: '只共享人人都有的，不算' },
  en: {
    exact: 'same',
    broader: 'same broader concept',
    none: 'different',
    unknown: 'unknown on one side',
    common: 'only shares what every paper has (not counted)',
  },
}

export const frameDesignMatch: LocalizedSection<'frameDesignMatch'> = {
  zh: { exact: '同一种设计', broader: '同为原始研究，或同为综述', none: '一边是原始研究、一边是综述', unknown: '有一边不知道', common: '有一边不知道' },
  en: {
    exact: 'same design',
    broader: 'both primary studies, or both reviews',
    none: 'one primary study, one review',
    unknown: 'unknown on one side',
    common: 'unknown on one side',
  },
}

export const frameCaveat: LocalizedSection<'frameCaveat'> = {
  zh: {
    model_only: '这篇的分组标签全是模型建议（不计票），还没有人核对过',
    seed_is_secondary: '这篇是综述或 meta 分析：它不能当森林图的一行，同组里的原始研究才能',
    few_slots: '这篇只解析出不到两组标签，能对齐的很少',
    no_concepts: '没有概念词表：标签都分不了组',
  },
  en: {
    model_only: 'All grouped tags on this paper are model suggestions (not counted as votes); nobody has checked them yet',
    seed_is_secondary: 'This is a review or meta-analysis: it cannot be a row of a forest plot, the primary studies in its group can',
    few_slots: 'Fewer than two tag groups were resolved for this paper, so little can be aligned',
    no_concepts: 'No concept vocabulary: tags cannot be grouped',
  },
}
