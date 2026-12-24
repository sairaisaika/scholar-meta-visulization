/**
 * 词典的一片——插件设置页：每个设置项的标题、说明与可选值，分组、校验问题、生效方式、单位，以及插件密钥。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

export const setting: LocalizedSection<'setting'> = {
  zh: {
    'binding.machinePolicy': {
      label: '机器绑定策略', help: '编辑还没确认的标签，要不要按外部库的自动补全结果自动对应主题。',
      options: { first_hit: '第一条候选就用（图上标「未经确认」）', exact_only: '名称完全相同才用，其余等编辑', off: '只用编辑确认的' },
    },
    'external.gate': {
      label: '外部查询范围', help: '哪些标签会拿去问外部文献库。只问公开文章里出现过的标签，读者随手输入的字符串就不会变成对第三方的查询。',
      options: { onsite_tags_only: '只问公开文章里出现过的标签（推荐）', any: '任何标签都问' },
    },
    'external.dailyCreditBudget': { label: '外部库每日额度', help: '每个 UTC 日最多花多少 OpenAlex credit；花完后收费请求暂停到第二天，免费请求照常。0 表示只用免费请求。' },
    'external.sampleSize': { label: '外部示例篇数', help: '标签页与主题页上列出的外部文献篇数（被引最多的若干篇，是示例，不代表全体）。' },
    'external.maxReferenceDois': { label: '引用证据最多查几篇', help: '给编辑推荐绑定时，最多查多少篇参考文献的主题（每 50 篇 1 credit）。' },
    'cache.resolveDays': { label: '标签匹配结果缓存', help: '标签 → 主题的自动匹配结果保存几天。' },
    'cache.bundleDays': { label: '主题树缓存', help: '主题的上级与兄弟保存几天（兄弟没取全的不写缓存）。' },
    'cache.sampleDays': { label: '外部示例缓存', help: '外部示例文献保存几天。' },
    'cache.countsDays': { label: '全量计数缓存', help: '主题的全量格子保存几天（冷启动一次约 17 credit）。' },
    'onsite.label': { label: '站内来源名称', help: '脚注里站内文章的来源名，比如站名或栏目名。' },
    'onsite.license': { label: '站内文章许可', help: '站内文章的许可（比如 CC BY 4.0），脚注逐条印出。' },
    'onsite.reviewGate': {
      label: '审阅门槛',
      help: '打开后，只有站点标记为「已审阅」的文章（比如有资质的人评论或审核过）才进标签与研究图谱；还没审阅的照常发表，只是暂不计入，图上会写明还有几篇在等。',
      options: { off: '不设门槛', reviewed_only: '只计入已审阅的文章' },
    },
    'graph.minSupport': { label: '共现图门槛', help: '标签与共现至少出现几次才画进共现图（读者请求没指定时的缺省值）。' },
    'graph.maxNodes': { label: '共现图最多标签数', help: '共现图最多画几个标签（读者请求没指定时的缺省值）。' },
    'http.cacheMaxAge': { label: '读口缓存时长', help: '公开读口成功响应的 Cache-Control max-age。' },
    'http.route.map': { label: '开放「研究图谱」读口', help: 'GET /map：标签与主题的研究图谱。' },
    'http.route.counts': { label: '开放「全量计数」读口', help: 'GET /counts：最花外部额度的读口。' },
    'http.route.tagCounts': { label: '开放「标签站内层」读口', help: 'GET /tags/counts：一个标签下站内文章的分布。' },
    'http.route.tagGraph': { label: '开放「标签共现图」读口', help: 'GET /tags/graph：站内标签的共现图。' },
    'ledger.modelMinConfidence': { label: '模型断言的置信门槛', help: '模型给论文打的标签，置信度低于这个百分比的不参与裁决（没给置信度的照算）。' },
    'ledger.reviewTier': {
      label: '审核修改申请的最低层级', help: '谁可以批准或驳回「修改论文标签」的申请；还要不低于所涉标签现行结论的层级，且不能审自己的申请。',
      options: { maintainer: '维护者', editor: '编辑', contributor: '贡献者' },
    },
    'ledger.apply': {
      label: '账本结论怎么用到统计上', help: '只有「有」计入统计；有争议的一律先不计入。服务接了账本才起作用。',
      options: { merge: '合并：作者的标签按账本增删', ledger_only: '只用账本的结论', off: '不用（只看作者的标签）' },
    },
    'community.apply': {
      label: '社区标注导出怎么用', help: '接了社区标注导出才起作用。只有「有」（accepted / confirmed）的标签与核验过的数字会进统计；pending 的一律先不计入。',
      options: { off: '不用', tags_only: '只把社区标签并进账本', tags_and_records: '社区记录也进标签级与主题级图谱' },
    },
    'community.minVerification': {
      label: '社区数字至少要哪一档核验', help: '抄错一位比没有更糟：缺省要第二个人盲复录一致（double）。编辑层提出或认可的算 editor。平台要求盲复录时（缺省如此），一个人抄的数字还是「待定」，选哪一档都不会进来；「一人抄录即可」只在平台关掉了这项要求时才多放行数字。',
      options: { single: '一人抄录即可', double: '另一人盲复录一致', editor: '编辑层核验' },
    },
    'community.tagStates': {
      label: '社区的「没有」「有争议」要不要一起用', help: '缺省只下发「有」：账本合并时任何非「有」的结论都会去掉作者自己打的标签，一张社区反对票不该有这种效力。',
      options: { present_only: '只用「有」', with_negative: '连「没有」「有争议」一起用' },
    },
  },
  en: {
    'binding.machinePolicy': {
      label: 'Automatic binding policy', help: 'Whether tags without an editor decision are matched to a topic automatically from the external autocomplete.',
      options: {
        first_hit: 'Use the first candidate (marked as unreviewed)',
        exact_only: 'Exact name matches only; the rest wait for an editor',
        off: 'Editor-confirmed bindings only',
      },
    },
    'external.gate': {
      label: 'External query scope',
      help: 'Which tags are sent to the external index. Querying only tags used in public articles keeps arbitrary reader input from becoming third-party queries.',
      options: { onsite_tags_only: 'Only tags used in public articles (recommended)', any: 'Any tag' },
    },
    'external.dailyCreditBudget': {
      label: 'Daily external credit budget',
      help: 'OpenAlex credits allowed per UTC day. When used up, paid requests pause until the next day; free requests continue. 0 means free requests only.',
    },
    'external.sampleSize': {
      label: 'External sample size',
      help: 'How many external works are listed on tag and topic pages (the most cited ones: a sample, not the whole).',
    },
    'external.maxReferenceDois': {
      label: 'Reference DOIs to check',
      help: 'How many reference DOIs are looked up when suggesting bindings to editors (1 credit per 50).',
    },
    'cache.resolveDays': { label: 'Tag match cache', help: 'Days to keep automatic tag → topic matches.' },
    'cache.bundleDays': { label: 'Topic tree cache', help: 'Days to keep a topic\'s ancestors and siblings (incomplete sibling lists are not cached).' },
    'cache.sampleDays': { label: 'External sample cache', help: 'Days to keep external sample works.' },
    'cache.countsDays': { label: 'Full counts cache', help: 'Days to keep a topic\'s full counts (about 17 credits per cold start).' },
    'onsite.label': { label: 'On-site source name', help: 'Source name printed in footnotes for on-site articles, such as the site or section name.' },
    'onsite.license': { label: 'On-site licence', help: 'Licence of on-site articles (for example CC BY 4.0), printed in footnotes.' },
    'onsite.reviewGate': {
      label: 'Review gate',
      help: 'When on, only articles your site marks as reviewed (for example, commented on or checked by a qualified person) count towards tags and the evidence map. Unreviewed articles stay published but are not counted yet, and the map says how many are waiting.',
      options: { off: 'No gate', reviewed_only: 'Count reviewed articles only' },
    },
    'graph.minSupport': {
      label: 'Tag graph threshold',
      help: 'Minimum occurrences for a tag or co-occurrence to be drawn (default when a request does not say).',
    },
    'graph.maxNodes': { label: 'Tag graph size', help: 'Maximum number of tags in the tag graph (default when a request does not say).' },
    'http.cacheMaxAge': { label: 'API cache lifetime', help: 'Cache-Control max-age of successful public API responses.' },
    'http.route.map': { label: 'Enable the evidence-map route', help: 'GET /map: evidence maps for tags and topics.' },
    'http.route.counts': { label: 'Enable the counts route', help: 'GET /counts: the route that spends the most external credits.' },
    'http.route.tagCounts': { label: 'Enable the tag-counts route', help: 'GET /tags/counts: on-site distributions for a tag.' },
    'http.route.tagGraph': { label: 'Enable the tag-graph route', help: 'GET /tags/graph: co-occurrence graph of on-site tags.' },
    'ledger.modelMinConfidence': {
      label: 'Model confidence threshold',
      help: 'Model tag assertions below this confidence (in percent) are ignored when deciding; assertions without a confidence still count.',
    },
    'ledger.reviewTier': {
      label: 'Minimum reviewer tier',
      help: 'Who can accept or reject requests to change a paper\'s tags. Reviewers must also be at least at the tier that decided the affected tags, and cannot review their own requests.',
      options: { maintainer: 'Maintainer', editor: 'Editor', contributor: 'Contributor' },
    },
    'ledger.apply': {
      label: 'How ledger decisions reach the counts',
      help: 'Only present tags are counted; disputed tags are always left out. Takes effect only when the service has a ledger.',
      options: { merge: 'Merge: add and remove author tags per the ledger', ledger_only: 'Use ledger decisions only', off: 'Off (author tags only)' },
    },
    'community.apply': {
      label: 'How the community annotation export is used',
      help: 'Takes effect only when a community export is connected. Only present tags (accepted / confirmed) and verified numbers are counted; pending annotations are always left out.',
      options: {
        off: 'Off',
        tags_only: 'Merge community tags into the ledger only',
        tags_and_records: 'Community records also join tag- and topic-level maps',
      },
    },
    'community.minVerification': {
      label: 'Minimum verification for community numbers',
      help: 'A misread digit is worse than no number: by default a second person must blindly re-extract the same values (double). Rows proposed or endorsed by editors count as editor. While the platform requires blind re-extraction (its default), a number transcribed by one person stays pending and is left out at every level; “One transcription is enough” only lets more numbers through when the platform has turned that requirement off.',
      options: { single: 'One transcription is enough', double: 'A second blind re-extraction agrees', editor: 'Editor-tier verification' },
    },
    'community.tagStates': {
      label: 'Also use community “absent” and “disputed”',
      help: 'By default only “present” is passed on: when the ledger merges, any non-present decision removes the author’s own tag, and a single community objection should not have that power.',
      options: { present_only: 'Present only', with_negative: 'Include absent and disputed' },
    },
  },
}

export const settingGroup: LocalizedSection<'settingGroup'> = {
  zh: { binding: '标签绑定', external: '外部文献库', cache: '缓存', onsite: '站内文章', graph: '共现图', http: '公开读口', ledger: '标签账本', community: '社区标注' },
  en: {
    binding: 'Tag binding',
    external: 'External index',
    cache: 'Cache',
    onsite: 'On-site articles',
    graph: 'Tag graph',
    http: 'Public API',
    ledger: 'Tag ledger',
    community: 'Community annotation',
  },
}

export const settingIssue: LocalizedSection<'settingIssue'> = {
  zh: {
    not_an_object: '设置不是一个对象，全部用缺省值。',
    unknown_key: '当前版本不认识这个设置（可能来自更新的版本），已忽略；升级后会自动生效。',
    wrong_type: '类型不对，用缺省值。',
    out_of_range: '超出允许范围，用缺省值。',
    not_an_option: '不是可选值之一，用缺省值。',
    too_long: '太长，用缺省值。',
  },
  en: {
    not_an_object: 'Settings are not an object; all defaults are used.',
    unknown_key: 'This version does not know this setting (it may come from a newer version); ignored until you upgrade.',
    wrong_type: 'Wrong type; the default is used.',
    out_of_range: 'Out of range; the default is used.',
    not_an_option: 'Not one of the allowed values; the default is used.',
    too_long: 'Too long; the default is used.',
  },
}

export const settingApply: LocalizedSection<'settingApply'> = {
  zh: { live: '改了立即生效', restart: '重启服务后生效' },
  en: { live: 'Applies immediately', restart: 'Applies after a restart' },
}

export const settingUnit: LocalizedSection<'settingUnit'> = {
  zh: { credits: 'credit', days: '天', seconds: '秒', items: '个', percent: '%' },
  en: { credits: 'credits', days: 'days', seconds: 'seconds', items: 'items', percent: '%' },
}

export const pluginSecret: LocalizedSection<'pluginSecret'> = {
  zh: {
    'external.apiKey': {
      label: 'OpenAlex API key',
      help: '可选。配了走你自己的额度，不配走公共额度。只放在服务器的环境变量里；引擎只把它放进请求头，永不进网址、日志与出处。',
    },
  },
  en: {
    'external.apiKey': {
      label: 'OpenAlex API key',
      help: 'Optional. With a key, requests use your own quota; without one, the shared quota. Keep it in a server environment variable only; the engine puts it in the request header and never in URLs, logs or provenance.',
    },
  },
}
