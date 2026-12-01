/**
 * 演示页自己的界面文案（中 / 英）。引擎的文案（阶梯各级的名字、降级原因、图种名、画不了的原因……）一律用引擎词典，不在这里重写。
 */
import type { EvidenceViewKind } from '../../src/types'
import type { ScenarioId } from './fixtures'

export type Locale = 'zh' | 'en'

interface ScenarioText { name: string; about: string }

export interface DemoText {
  title: string
  /** 冒号：中文全角，英文半角加空格 */
  sep: string
  tagline: string
  intro: string
  /** 折叠块的标题前缀（「展开：」/「More: 」） */
  more: string
  fictional: string
  source: string
  /** 这一页怎么来的：数据从哪来、怎么打标签、怎么出数据、怎么出图；三块各用什么数据；试一个标签 */
  how: {
    title: string
    lead: string
    steps: Array<{ name: string; text: string }>
    sourcesTitle: string
    sources: Array<{ section: string; href: string; data: string; code: string }>
    dataLabel: string
    codeLabel: string
    stepsTitle: string
    tryTitle: string
    tryLabel: string
    tryHelp: string
    tryKey: (key: string) => string
    tryInvalid: string
    tryCount: (n: number) => string
    tryNone: string
    tryBound: (topic: string) => string
    tryUnbound: string
    tryOpen: string
  }
  ladderTitle: string
  ladderLead: string
  ladderMore: string
  whyLadder: string
  /** 森林图旁边那一组专业数字（合起来的结果、敏感性分析、偏倚风险、证据确定性）折起来的标题 */
  exactNumbers: string
  scenarios: Record<ScenarioId, ScenarioText>
  requires: Record<EvidenceViewKind, string>
  reached: string
  missing: string
  notReached: string
  alsoPossible: string
  satisfied: (usable: number, total: number) => string
  /** 点估计与区间：0.42（0.10 至 0.74） */
  interval: (value: string, lo: string, hi: string) => string
  /** 分组名带个数：偏向干预（5） */
  counted: (label: string, n: number) => string
  whyNotHigher: string
  pooling: string
  study: (key: string) => string
  pooledRow: string
  predictionNote: string
  favoursRight: string
  favoursLeft: string
  effectAxis: string
  noDiamond: string
  estimatesNote: (median: string, q1: string, q3: string) => string
  median: string
  pAxis: string
  nAxis: string
  contour: string
  heightNote: string
  countByDesign: string
  claimsNote: string
  table: string
  columns: { study: string; design: string; direction: string; effect: string; ci: string; p: string; n: string; claim: string; rob: string }
  /** 偏倚风险与证据确定性（0.3.0） */
  robHeader: string
  riskOfBias: string
  sensitivity: string
  certainty: string
  certaintyExample: { outcome: string; source: string }
  appraisalNote: string
  /** 下钻（0.4.0） */
  explore: {
    title: string; lead: string; leadMore: string; howToRead: string; gateWhat: string; gate: string; gateHelp: string; crumbs: string; works: string; linksHint: string
    facetTopics: string; facetTags: string; facetVenues: string; locked: string; loading: string; unavailable: string
    none: string; fake: string; fakeLink: string
    /** 引用为什么引、一篇文章的位置（0.5.0） */
    ctxOpen: string; citeTitle: string; citeLead: string; undeclaredChip: string; meaningTitle: string
    /** 为什么主题下面是这几个标签：编辑配的 */
    bindingNote: (tags: readonly string[], topic: string) => string
  }
  menuTitle: string
  menuLead: string
  menuMore: string
  whyMenu: string
  presets: Record<PresetId, string>
  controls: {
    partition: string; buckets: string; isYear: string; hasCross: string; hasOverlap: string
    onsite: string; onsiteN: string; sampleGate: string; gateUnset: string; gatePass: string; gateFail: string; records: string
  }
  canDraw: string
  cannotDraw: string
  footer: string
}

export type PresetId = 'design' | 'year' | 'topics' | 'onsite_small' | 'onsite_gate'

export const TEXT: Record<Locale, DemoText> = {
  zh: {
    title: 'scholar-meta 演示',
    sep: '：',
    tagline: '数据够画什么，就画什么。不多画，也不藏。',
    intro: '这一页能玩三样：换一组研究，看能画出什么图；从大类一路点到文章；拨一拨数字的样子，看哪些图能画。',
    more: '展开：',
    fictional: '研究、期刊、链接全是编的。页面不连网。',
    source: '源码与文档',
    how: {
      title: '这一页是怎么做出来的',
      lead: '数据是编的，但每个数、每张图、每句话，都是引擎真正的代码算出来的——和你装的那份一模一样。',
      stepsTitle: '四步：从数据到图',
      steps: [
        { name: '① 拿数据', text: '网站上的文章、一个公开的论文库、编辑的决定。' },
        { name: '② 贴标签', text: '先把写法洗干净（#CBT-I 和 cbt-i 算同一个），再由编辑对到论文库的主题。' },
        { name: '③ 算数', text: '先检查数字对不对，再数篇数。不到 30 篇，只给篇数，不给百分比。' },
        { name: '④ 挑图', text: '看每篇研究带了什么数据，挑最好的、但诚实的那种图。' },
      ],
      sourcesTitle: '这一页三块各用什么数据',
      sources: [
        { section: '能画什么图', href: '#ladder-h', data: '6 组编好的研究，每组带的数据不一样。点「表格」能看到每一篇。', code: 'pickEvidenceView 挑图，poolEvidence 合起来算，presentView 写文字' },
        { section: '从大类点到文章', href: '#explore-h', data: '一棵编的分类树、10 篇编的外部论文、6 篇编的站内文章；编辑把 3 个标签对到了一个主题。', code: '真正的服务层 createEvidenceService，只是把外部论文库换成了这棵编的树' },
        { section: '哪些图能画', href: '#menu-h', data: '没有研究，只有你拨出来的「数字的样子」。', code: 'chartAvailabilityFor 判 14 种图，presentChartMenu 写文字' },
      ],
      dataLabel: '数据',
      codeLabel: '代码',
      tryTitle: '试一试：打一个标签',
      tryLabel: '输入一个标签',
      tryHelp: '写法不同的会算成同一个（#CBT-I、cbt-i、ＣＢＴ－Ｉ）。但不翻译：「焦虑」和「anxiety」是两个标签。',
      tryKey: (key) => `洗干净以后是：${key}`,
      tryInvalid: '空的或太长，不算标签。',
      tryCount: (n) => `演示里有 ${n} 篇文章带它`,
      tryNone: '演示里没有文章带它',
      tryBound: (topic) => `编辑已经把它对到主题「${topic}」`,
      tryUnbound: '还没有编辑给它对主题。真的网站会让机器按名字去找，并写明「没确认」；演示不连网，不找。',
      tryOpen: '去「从大类点到文章」里看它',
    },
    ladderTitle: '能画出什么图',
    ladderLead: '选一组研究。下面这一列从最好的图往下排，第一种数据够用的，就是能诚实画出来的图。',
    whyLadder: '怎么挑的',
    exactNumbers: '具体的数（给想细看的人）',
    ladderMore: '只看每篇研究带了哪些数据（点「表格」能看到），不看结论是不是「显著」。只要有一篇带了范围，就能画森林图；但要把它们合起来画一个菱形，每篇都得带范围，少一篇也不行。宁可画简单的图，也不画骗人的图。',
    scenarios: {
      pooled: { name: '6 个随机试验，数字和范围都有', about: '6 篇都写了效果有多大、大概在什么范围，做法也一样，所以能合起来画一个菱形。其中一篇做得不太可靠，另外给出去掉它之后的结果。' },
      mixed: { name: '一样的数，但做法不一样', about: '有两篇换成了「跟踪观察」的研究。每篇照样画，但不同做法的研究不合在一起，所以没有菱形。' },
      estimates: { name: '只有数字，没有范围', about: '写了效果有多大，没写大概在什么范围：只画点，不画线，不合起来。' },
      albatross: { name: '只有方向、p 值和人数', about: '没写效果有多大，但写了 p 值和多少人参加：靠这两个看效果大概多大。' },
      direction: { name: '只知道方向', about: '只说了偏向哪边：数一数各偏向哪边，不按「显著」数。' },
      claims: { name: '只说了「显著 / 不显著」', about: '按「显著」数票会骗人。这里只回答：有没有研究、有多少、是什么研究。' },
    },
    requires: {
      forest: '要有：效果的数字 + 大概的范围',
      estimates: '要有：效果的数字',
      albatross: '至少 2 篇要有：方向 + p 值 + 人数',
      direction: '要有：偏向哪边',
      gap_map: '有研究就行',
    },
    reached: '就画这个',
    missing: '还差：',
    notReached: '不够',
    alsoPossible: '也能画，但说得更少',
    satisfied: (usable, total) => `${usable} / ${total} 篇够用`,
    interval: (value, lo, hi) => `${value}（${lo} 至 ${hi}）`,
    counted: (label, n) => `${label}（${n}）`,
    whyNotHigher: '为什么不是更好的图',
    pooling: '合起来',
    study: (key) => `研究 ${key}`,
    pooledRow: '合起来',
    predictionNote: '菱形两边的细线：如果再做一个新研究，它的真实效果大概会落在这里。',
    favoursRight: '偏向干预 →',
    favoursLeft: '← 偏向对照',
    effectAxis: '标准化均数差（SMD）',
    noDiamond: '不画菱形：',
    estimatesNote: (median, q1, q3) => `中位数 ${median}，四分位距 ${q1} 至 ${q3}。`,
    median: '中位数',
    pAxis: 'p 值（左：不利于干预；右：偏向干预）',
    nAxis: '样本量 N',
    contour: '等效应线：标准化均数差 d',
    heightNote: '柱子高低表示研究类型：高＝随机试验，中＝跟踪观察，低＝一次性调查或个案。',
    countByDesign: '按研究设计计数',
    claimsNote: '这些研究只说了「显著 / 不显著」。人少的研究常常「不显著」，但不等于没效果；按这个数票，研究越多越歪（Cochrane Handbook 12.2.2.1）。所以这里不比显著不显著。',
    table: '表格',
    columns: { study: '研究', design: '设计', direction: '方向', effect: '效应量', ci: '95% 置信区间', p: 'p', n: 'N', claim: '作者自报', rob: '偏倚风险' },
    robHeader: '偏倚',
    riskOfBias: '偏倚风险',
    sensitivity: '敏感性分析',
    certainty: '证据确定性',
    certaintyExample: { outcome: '焦虑症状评分（虚构）', source: '虚构的评定人（仅供演示）' },
    appraisalNote: '「靠不靠谱」的打分是编的。引擎自己不打分，只用别人打好的分，写明是谁打的，再另算一遍去掉不靠谱的研究之后的结果。',
    explore: {
      title: '从大类一路点到文章',
      lead: '像翻目录一样：大类 → 领域 → 小领域 → 主题 → 文章。一直点到最里面。',
      howToRead: '怎么看这些条',
      gateWhat: '「审阅过」是什么意思',
      leadMore: '条越长，篇数越多。只比大小，不算百分比——因为一篇论文可以同时在好几类里。点到最里面，能看到每篇是什么研究、发在哪、能不能免费读、谁引用了谁、为什么引。',
      gate: '只算审阅过的文章',
      gateHelp: '比如「至少有一位认证专家评论过」。谁算专家，由网站自己定。没审阅的照常发表，只是先不算进来，页面会写还有几篇在等。',
      crumbs: '位置',
      works: '文章',
      linksHint: '把鼠标移到一篇文章上，会亮出和它互相引用的文章。',
      facetTopics: '这批作品还挂着的主题',
      facetTags: '这批文章还挂着的站内标签',
      facetVenues: '发在哪些期刊',
      locked: '演示只做了一条路，灰色的点不进去。',
      loading: '正在取数据…',
      unavailable: '暂时取不到，稍后再试。',
      none: '没有',
      fake: '这一节的分类、篇数、文章、期刊、链接都是编的。用的是引擎真正的代码，只是把外部论文库换成了一棵编的树。',
      ctxOpen: '它是什么研究、和别的文章什么关系',
      citeTitle: '它们互相引用：为什么引',
      citeLead: '只说作者或编辑写明的理由。没写的，就写「没说明」——引擎不猜。',
      undeclaredChip: '没说明为什么引',
      meaningTitle: '这些用途各推进了什么',
      bindingNote: (tags, topic) => `为什么是这几个标签：编辑把${tags.map((x) => `「${x}」`).join('')}对到了主题「${topic}」。别的标签还没人对，只在站内数。`,
      fakeLink: '演示用的虚构链接',
    },
    menuTitle: '哪些图能画',
    menuLead: '拨一拨「数字的样子」，看哪些图能画。画不了的图灰着，写明差什么。',
    whyMenu: '怎么判断的',
    menuMore: '这里没有研究，只看数字长什么样：每篇是不是只进一个格子？有几个格子？是不是按年份？有没有两种分法交叉？比如一篇论文能同时属于好几个主题，就不能画饼图——饼的每块加起来要正好是一整个。',
    presets: {
      design: '按研究类型数',
      year: '按年份数',
      topics: '按主题数（一篇能属好几个）',
      onsite_small: '网站文章，只有 12 篇',
      onsite_gate: '网站文章，篇数不够要求',
    },
    controls: {
      partition: '每篇只进一个格子', buckets: '有几个格子有数', isYear: '按年份分', hasCross: '同时按两种方式分（比如年份 × 研究类型）', hasOverlap: '一篇能进好几个格子',
      onsite: '数的是网站自己的文章', onsiteN: '篇数', sampleGate: '网站的最低篇数要求', gateUnset: '不设', gatePass: '够了', gateFail: '不够',
      records: '把上面选的那组研究也带上',
    },
    canDraw: '能画',
    cannotDraw: '画不了',
    footer: '每种图能回答什么、不能回答什么，以及这些规矩的出处：见仓库里的 docs/charts.md。',
  },
  en: {
    title: 'scholar-meta demo',
    sep: ': ',
    tagline: 'Draw what the data can honestly support. No more, and nothing hidden.',
    intro: 'Three things to play with: pick a set of studies and see which chart they allow; click from a big topic down to the articles; change what the counts look like and see which charts work.',
    more: 'More: ',
    fictional: 'The studies, journals and links are all made up. The page makes no network requests.',
    source: 'Source and docs',
    how: {
      title: 'How this page is made',
      lead: 'The data is made up, but every number, chart and sentence comes from the engine’s real code: the same code you would install.',
      stepsTitle: 'Four steps from data to chart',
      steps: [
        { name: '① Get data', text: 'Articles on a site, an open index of papers, and editors’ decisions.' },
        { name: '② Tag', text: 'Clean up spellings first (#CBT-I and cbt-i count as one), then an editor matches the tag to a topic in the index.' },
        { name: '③ Count', text: 'Check the numbers first, then count papers. Under 30 papers: counts only, no percentages.' },
        { name: '④ Choose a chart', text: 'Look at what data each study has, and pick the best chart that is still honest.' },
      ],
      sourcesTitle: 'What data each section of this page uses',
      sources: [
        { section: 'Which chart', href: '#ladder-h', data: 'Six made-up groups of studies, each with different data. Open “Table” to see every study.', code: 'pickEvidenceView picks the chart, poolEvidence pools, presentView writes the text' },
        { section: 'From topic to articles', href: '#explore-h', data: 'A made-up topic tree, 10 made-up outside papers and 6 made-up site articles; an editor matched 3 tags to one topic.', code: 'The real service layer createEvidenceService, with the outside index swapped for this made-up tree' },
        { section: 'Which charts work', href: '#menu-h', data: 'No studies, only the “shape of the counts” you set.', code: 'chartAvailabilityFor checks 14 charts, presentChartMenu writes the text' },
      ],
      dataLabel: 'Data',
      codeLabel: 'Code',
      tryTitle: 'Try it: type a tag',
      tryLabel: 'Type a tag',
      tryHelp: 'Different spellings count as one (#CBT-I, cbt-i, ＣＢＴ－Ｉ). But nothing is translated: “anxiety” and “焦虑” stay two tags.',
      tryKey: (key) => `After cleaning up: ${key}`,
      tryInvalid: 'Empty or too long: not a tag.',
      tryCount: (n) => `Articles in the demo with this tag: ${n}`,
      tryNone: 'No article in the demo has this tag',
      tryBound: (topic) => `An editor has matched it to the topic “${topic}”`,
      tryUnbound: 'No editor has matched it to a topic yet. A real site would let a machine look by name and mark it “not confirmed”; the demo is offline, so it does not look.',
      tryOpen: 'See it under “From a big topic down to the articles”',
    },
    ladderTitle: 'Which chart can you draw',
    ladderLead: 'Pick a group of studies. The list below goes from the best chart to the simplest; the first one the data can support is the honest choice.',
    whyLadder: 'How it picks',
    exactNumbers: 'The exact numbers (for a closer look)',
    ladderMore: 'Only what data each study has matters (open “Table” to see it), never whether its result was “significant”. One study with a range is enough for a forest plot; but to combine them into a diamond, every study needs a range. Better a simple chart than a misleading one.',
    scenarios: {
      pooled: { name: '6 randomised trials, with numbers and ranges', about: 'All 6 say how big the effect was and roughly within what range, and they were done the same way, so they can be combined into a diamond. One was done less reliably, so the result without it is shown too.' },
      mixed: { name: 'Same numbers, different kinds of study', about: 'Two of them are now “follow people over time” studies. Each is still drawn, but different kinds of study are not combined, so there is no diamond.' },
      estimates: { name: 'Numbers, but no ranges', about: 'They say how big the effect was, not within what range: points only, no lines, nothing combined.' },
      albatross: { name: 'Only direction, p value and number of people', about: 'No effect size, but a p value and how many people took part: together they show roughly how big the effect was.' },
      direction: { name: 'Direction only', about: 'Each only says which way it points: count which way, never count “significant”.' },
      claims: { name: 'Only “significant / not significant”', about: 'Counting “significant” votes misleads. So this only answers: are there studies, how many, and what kind.' },
    },
    requires: {
      forest: 'Needs: the effect number + its rough range',
      estimates: 'Needs: the effect number',
      albatross: 'At least 2 need: direction + p value + number of people',
      direction: 'Needs: which way it points',
      gap_map: 'Any study will do',
    },
    reached: 'Draw this one',
    missing: 'Missing: ',
    notReached: 'Not enough',
    alsoPossible: 'Also possible, but says less',
    satisfied: (usable, total) => `${usable} of ${total} have enough`,
    interval: (value, lo, hi) => `${value} (${lo} to ${hi})`,
    counted: (label, n) => `${label} (${n})`,
    whyNotHigher: 'Why not a better chart',
    pooling: 'Combined',
    study: (key) => `Study ${key}`,
    pooledRow: 'Combined',
    predictionNote: 'The thin line beside the diamond: where the true effect in a new study would probably fall.',
    favoursRight: 'Favours intervention →',
    favoursLeft: '← Favours control',
    effectAxis: 'Standardised mean difference (SMD)',
    noDiamond: 'No diamond: ',
    estimatesNote: (median, q1, q3) => `Median ${median}, interquartile range ${q1} to ${q3}.`,
    median: 'Median',
    pAxis: 'p value (left: against the intervention; right: in favour)',
    nAxis: 'Sample size N',
    contour: 'Contours: standardised mean difference d',
    heightNote: 'Bar height shows the kind of study: tall = randomised trial, medium = follow-up study, short = one-off survey or case report.',
    countByDesign: 'Studies by design',
    claimsNote: 'These studies only say “significant / not significant”. Small studies are often “not significant” even when there is an effect; counting votes this way gets worse the more studies there are (Cochrane Handbook 12.2.2.1). So no significant-versus-not comparison is drawn.',
    table: 'Table',
    columns: { study: 'Study', design: 'Design', direction: 'Direction', effect: 'Effect', ci: '95% CI', p: 'p', n: 'N', claim: 'Author claim', rob: 'Risk of bias' },
    robHeader: 'RoB',
    riskOfBias: 'Risk of bias',
    sensitivity: 'Sensitivity analysis',
    certainty: 'Certainty of evidence',
    certaintyExample: { outcome: 'Anxiety symptom score (fictional)', source: 'a fictional rater (demo only)' },
    appraisalNote: 'The “how reliable” ratings are made up. The engine does not rate studies itself: it uses ratings someone else gave, says who gave them, and also shows the result without the unreliable studies.',
    explore: {
      title: 'From a big topic down to the articles',
      lead: 'Like a table of contents: domain → field → subfield → topic → articles. Keep clicking to the bottom.',
      howToRead: 'How to read the bars',
      gateWhat: 'What “reviewed” means',
      leadMore: 'Longer bars mean more papers. Bars only compare sizes, not percentages, because one paper can sit in several places. At the bottom you can see what kind of study each article is, where it was published, whether it is free to read, and who cites whom and why.',
      gate: 'Count reviewed articles only',
      gateHelp: 'For example “at least one verified expert has commented”. The site decides who counts as an expert. Unreviewed articles stay published, they are just not counted yet, and the page says how many are waiting.',
      crumbs: 'Location',
      works: 'Articles',
      linksHint: 'Point at an article to light up the articles it cites or is cited by.',
      facetTopics: 'Other topics these works carry',
      facetTags: 'Other on-site tags these articles carry',
      facetVenues: 'Where they were published',
      locked: 'The demo only fills in one path; grey rows cannot be opened.',
      loading: 'Loading…',
      unavailable: 'Not available right now; try again later.',
      none: 'None',
      fake: 'Topics, counts, articles, journals and links here are made up. It runs the engine’s real code, with the outside index swapped for a made-up tree.',
      ctxOpen: 'What kind of study it is, and how it relates to the others',
      citeTitle: 'They cite each other: why',
      citeLead: 'Only reasons an author or editor wrote down. If nobody wrote one, it says “no reason given”: the engine does not guess.',
      undeclaredChip: 'No reason given',
      meaningTitle: 'What each purpose advances',
      bindingNote: (tags, topic) => `Why these tags: an editor matched ${tags.map((x) => `“${x}”`).join(', ')} to the topic “${topic}”. Nobody has matched the other tags yet, so they are only counted on the site.`,
      fakeLink: 'a fictional demo link',
    },
    menuTitle: 'Which charts work',
    menuLead: 'Change what the counts look like and see which charts work. Charts that do not work are greyed out, with what is missing.',
    whyMenu: 'How it decides',
    menuMore: 'There are no studies here, only the shape of the counts: does each paper go in just one box? How many boxes? Is it by year? Are two ways of splitting crossed? For example, if one paper can be in several topics, a pie chart does not work: a pie’s slices must add up to exactly one whole.',
    presets: {
      design: 'Count by study type',
      year: 'Count by year',
      topics: 'Count by topic (a paper can have several)',
      onsite_small: 'Site articles, only 12',
      onsite_gate: 'Site articles, below the site’s minimum',
    },
    controls: {
      partition: 'Each paper in just one box', buckets: 'Boxes with a count', isYear: 'Split by year', hasCross: 'Split two ways at once (e.g. year × study type)', hasOverlap: 'A paper can be in several boxes',
      onsite: 'Counting the site’s own articles', onsiteN: 'Articles', sampleGate: 'Site’s minimum number of articles', gateUnset: 'Not set', gatePass: 'Enough', gateFail: 'Not enough',
      records: 'Also bring the group of studies chosen above',
    },
    canDraw: 'Can draw',
    cannotDraw: 'Cannot draw',
    footer: 'What each chart can and cannot answer, and where these rules come from: docs/charts.md in the repository.',
  },
}
