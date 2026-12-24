/**
 * 词典的一片——一项研究自己的属性：研究设计（名字与白话）、作者自报的结果类型、效应方向、效应量的度量。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

export const studyDesign: LocalizedSection<'studyDesign'> = {
  zh: {
    rct: '随机对照试验', non_randomised_controlled: '非随机对照研究', cohort: '队列研究', case_control: '病例对照研究',
    cross_sectional: '横断面研究', case_series: '病例系列', qualitative: '质性研究', mixed_methods: '混合方法研究',
    systematic_review: '系统综述', meta_analysis: '元分析', narrative_review: '叙述性综述', other: '其他设计',
  },
  en: {
    rct: 'Randomised controlled trial', non_randomised_controlled: 'Non-randomised controlled study', cohort: 'Cohort study',
    case_control: 'Case-control study', cross_sectional: 'Cross-sectional study', case_series: 'Case series',
    qualitative: 'Qualitative study', mixed_methods: 'Mixed-methods study', systematic_review: 'Systematic review',
    meta_analysis: 'Meta-analysis', narrative_review: 'Narrative review', other: 'Other design',
  },
}

export const studyDesignMeaning: LocalizedSection<'studyDesignMeaning'> = {
  zh: {
    rct: '把参与者随机分到干预组和对照组再比较。这是检验「某个干预有没有效果」最直接的办法；样本小、时间短的试验结论仍可能不稳。',
    non_randomised_controlled: '有对照组，但不是随机分组。能比较做与不做的差别，可两组本来就可能不一样，因果结论要打折扣。',
    cohort: '跟踪一群人一段时间，看谁后来出现了什么结果。适合研究风险因素和长期结果；看到的是关联，不一定是因果。',
    case_control: '拿有某种结果的人和没有的人，回头比较他们过去的经历。适合研究少见的情况；容易受回忆偏差影响，只能看关联。',
    cross_sectional: '在同一个时间点调查一群人。能描述现状、发现哪些因素一起出现；分不清谁先谁后，回答不了因果。',
    case_series: '描述几位到几十位病人的情况。能提出新问题、记录少见现象；没有对照组，说明不了效果。',
    qualitative: '通过访谈、观察等了解人的经历和看法。回答「为什么」「是什么感受」；不用来估计效果有多大。',
    mixed_methods: '同时用数字和访谈等方法，既看结果也看经历；结论强不强，看各部分各自做得怎样。',
    systematic_review: '按事先定好的规则检索、筛选并评价一个问题的全部相关研究。比任何单项研究更能看清全貌；质量取决于纳入的研究。',
    meta_analysis: '把多项研究的数字合起来算一个总体效果，比单项研究更精确；研究之间差别很大时，合起来的数字要谨慎看。',
    narrative_review: '作者对一个领域的概述，适合入门；没有固定的检索与筛选规则，可能只挑了一部分研究。',
    other: '其他设计：它能回答什么，要看原文的方法部分。',
  },
  en: {
    rct: 'Participants are randomly split into a group that gets the intervention and one that does not. The most direct test of whether an intervention works; small or short trials can still mislead.',
    non_randomised_controlled: 'Has a comparison group, but people were not randomly assigned. It can compare outcomes, but the groups may have differed from the start, so cause and effect is less certain.',
    cohort: 'Follows a group of people over time to see who develops what. Good for risk factors and long-term outcomes; it shows associations, not necessarily cause and effect.',
    case_control: 'Compares people with an outcome to people without it, looking back at their past. Useful for rare conditions; prone to recall bias and shows associations only.',
    cross_sectional: 'A snapshot of a group at one point in time. It describes how common things are and what goes together; it cannot tell what came first, so not cause and effect.',
    case_series: 'Describes a handful of patients. Good for raising new questions and recording rare events; with no comparison group it cannot show that something works.',
    qualitative: 'Uses interviews or observation to understand people’s experiences and views. It answers “why” and “what is it like”; it is not designed to measure how big an effect is.',
    mixed_methods: 'Combines numbers with interviews or observation, looking at both outcomes and experiences; how strong it is depends on each part.',
    systematic_review: 'Searches for, selects and appraises all the studies on a question by rules set in advance. It shows the bigger picture better than any single study; it is only as good as the studies it includes.',
    meta_analysis: 'Combines the numbers from several studies into one overall estimate, more precise than any single study; when the studies differ a lot, the pooled number needs care.',
    narrative_review: 'An expert’s overview of a field, a good way in; without set search rules it may cover only some of the studies.',
    other: 'Another design: see its methods section for what it can answer.',
  },
}

export const claim: LocalizedSection<'claim'> = {
  zh: { significant: '报告显著', non_significant: '报告不显著', mixed: '结果混合', not_applicable: '不适用' },
  en: { significant: 'Reported significant', non_significant: 'Reported not significant', mixed: 'Mixed results', not_applicable: 'Not applicable' },
}

export const direction: LocalizedSection<'direction'> = {
  zh: { favours: '偏向干预', against: '不利于干预', unclear: '不明确', not_applicable: '不适用' },
  en: { favours: 'Favours the intervention', against: 'Against the intervention', unclear: 'Unclear', not_applicable: 'Not applicable' },
}

export const metric: LocalizedSection<'metric'> = {
  zh: {
    smd: '标准化均数差（SMD）', md: '均数差（MD）', hedges_g: "Hedges' g", cohens_d: "Cohen's d", or: '比值比（OR）',
    rr: '相对危险度（RR）', hr: '风险比（HR）', r: '相关系数（r）', prevalence: '患病率', other: '其他度量',
  },
  en: {
    smd: 'Standardised mean difference (SMD)', md: 'Mean difference (MD)', hedges_g: "Hedges' g", cohens_d: "Cohen's d",
    or: 'Odds ratio (OR)', rr: 'Risk ratio (RR)', hr: 'Hazard ratio (HR)', r: 'Correlation (r)', prevalence: 'Prevalence', other: 'Other measure',
  },
}
