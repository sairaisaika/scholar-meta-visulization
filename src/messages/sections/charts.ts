/**
 * 词典的一片——图种菜单：每种图的名字，和「这种图现在画不了」的原因。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

export const chart: LocalizedSection<'chart'> = {
  zh: {
    nodes: '主题关系', list: '被引最多的文献', bar: '条形图', timeseries: '时间序列', waffle: '华夫图', treemap: '树图',
    upset: '重叠（UpSet）', lorenz: '洛伦兹曲线', egm: '证据与缺口图', pie: '饼图', positive_rate: '阳性率',
    harvest: '收获图', albatross: '信天翁图', forest: '森林图',
  },
  en: {
    nodes: 'Topic map', list: 'Most-cited works', bar: 'Bar chart', timeseries: 'Time series', waffle: 'Waffle chart', treemap: 'Treemap',
    upset: 'Overlaps (UpSet)', lorenz: 'Lorenz curve', egm: 'Evidence and gap map', pie: 'Pie chart', positive_rate: 'Positive-result rate',
    harvest: 'Harvest plot', albatross: 'Albatross plot', forest: 'Forest plot',
  },
}

export const blocker: LocalizedSection<'blocker'> = {
  zh: {
    needs_partition: '这里一篇可以同时算进好几类，按面积或百分比堆起来会重复计算。',
    needs_year: '只有按年份分的才能画成随时间变化的线。',
    needs_cross: '要把两种分法交叉起来数才能画。',
    needs_overlap: '要知道一篇同时带了哪几个标签才能画。',
    too_few_buckets: '分出来的类太少，看不出形状。',
    too_many_buckets: '类太多，饼图看不清，请用条形图。',
    needs_onsite_significance: '要至少 30 篇写了结果类型的文章。',
    needs_more_onsite: '站内文章还不到 30 篇，百分比不可信；先看条形图上的篇数。',
    needs_direction: '缺「偏向哪边」这一项。',
    needs_exact_p: '缺准确的 p 值和人数。',
    needs_effect_size: '缺「效果有多大」的数字和它的范围。',
  },
  en: {
    needs_partition: 'A work can count in several groups here, so stacking by area or 100% would count it twice.',
    needs_year: 'Only a split by year can be drawn as a line over time.',
    needs_cross: 'Needs the works counted by two groupings at once.',
    needs_overlap: 'Needs to know which tags appear together on the same work.',
    too_few_buckets: 'Too few groups to show a shape.',
    too_many_buckets: 'Too many slices to read as a pie; use a bar chart.',
    needs_onsite_significance: 'Needs at least 30 articles that say what kind of result they got.',
    needs_more_onsite: 'Fewer than 30 on-site articles, too few for percentages to mean much; look at the bar chart counts instead.',
    needs_direction: 'Needs to know which way each study points.',
    needs_exact_p: 'Needs exact p-values and numbers of people.',
    needs_effect_size: 'Needs effect numbers with their ranges.',
  },
}
