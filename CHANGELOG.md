# Changelog

版本号遵循 semver 的 0.x 约定：0.x 期间，**次版本号**变化可能带破坏性改动，这里逐条写明。
契约（`src/types.ts`）默认只做加法；破坏性改动只在这里登记过的地方发生。
从 0.6.16 起，每条行为变化开头标明动的是哪一档规则：【稳定】是已上线的图与读口会用到的，升级前要看；【试行】是研究框架的分组与分圈、词表打标签的匹配细节，随补丁版本改。两档怎么分见 [架构可行性](docs/wiki/Architecture-feasibility.md) 第二节。

## 0.6.16（2026-12-28）

**拷 `src/` 要连同子目录整个拷，只拷一层会编译不过**：`src/` 下多了 `messages/` 与 `present/` 两个子目录和一批平铺的新文件，名单在下面。装包的不受影响。

契约（`src/types.ts`）没变，五个入口运行时导出的名字没变（接口快照零差异）。行为快照（`test/__snapshots__/regression.test.ts.snap`）多了一行：标签图谱的中文视图里多一个 `community_count: 0`（见下面 `SMV-HOST-017`，是新加的计数字段，那张图上没有社区记录所以是 0），其余零差异。
但有十三处行为改了，多数是一轮黑盒核对查出来的「文档这样说、实现没做到」，见下面「行为变了」；另加了两个可选的接口、一个视图字段与四句可选的文案，见「加了什么」。
其余是仓内的东西，其中 `src/` 有七个文件做了不改行为的内部整理，见「仓内」第一条；另一轮「同一规则只留一处」的整理又动了五个文件、加了三个内部文件，见「仓内」第二条；再一轮把词典按主题拆成小文件，`src/messages.ts` 只剩转出，文案搬进新目录 `src/messages/`，见「仓内」第三条；再一轮把 OpenAlex 适配器按职责拆成平铺的几个文件，`src/openalex.ts` 只留传输，见「仓内」第四条；再一轮把服务门面那个五百多行的函数拆成平铺的几个文件，`src/service.ts` 只留装配，见「仓内」第五条；再一轮把读口的路由表合成一份、服务端读口改成以路由名为键的分发表，见「仓内」第六条；再一轮把社区模块拆成平铺的五个文件，`src/community.ts` 只剩转出，见「仓内」第七条；再一轮把站内层拆成平铺的三个文件，`src/onsite.ts` 只剩转出，见「仓内」第八条；再一轮把标签账本的存储与门面、研究框架的概念词表与设计写法表各拆成自己的文件，见「仓内」第九条；再一轮把视图按界面拆开，`src/present.ts` 只剩转出，见「仓内」第十条——把 `src/` 原样拷走编译的接入方会看到这些文件有差异（多出来的三个文件、`src/messages/` 与 `src/present/` 两个整个目录、七个新的 `src/openalex-*.ts`、八个新的 `src/service-*.ts` 、`src/routes.ts`、`src/http-routes.ts` 、六个新的 `src/community-*.ts`、三个新的 `src/onsite-*.ts`、`src/ledger-store.ts`、`src/frames-vocabulary.ts` 与 `src/frames-design.ts` 要一起拷）。

### 行为变了
- 【稳定】**缓存未命中回 `null` 也算未命中**（`SMV-SOURCE-008`）。原先只认 `undefined`：接的缓存在没有这一条时回 `null`（常见的 KV 都这样），服务层会把它当成一条缓存着的「没问成」——外部层永远是「这次没能连上」，不去问、不写缓存、不记日志，也不会自己恢复。现在读到 `null` 照常去问。服务层从不往缓存里写 `null`，所以原先接对了的不受影响。
- 【稳定】**带着「这次没取到」的图谱响应不再带公共缓存头**（`SMV-SOURCE-009`）。图谱读口回 200 但外部那一层没问成（`external_match: 'unavailable'`）、往里一层没取到或没取全（`children: null`、`children_partial: true`）、确定性评级没取到（`certainty: null`）时，`Cache-Control` 从 `public, max-age=…` 改成 `no-store`；自己传了 `cacheControl` 的也一样。原先这种响应会被 CDN 或浏览器留 5 分钟（之后还可能再发一次过期副本），下一位读者拿到的仍是「没取到」。正文没有变。都取到了的、问到了确实没有的、防滥用闸挡下的，缓存头照旧。兄弟列表没取全的响应里没有标记，这一种仍带公共缓存头。
  **运行代价**：外部源出事期间，接了外部源的图谱响应都是 `no-store`，CDN 不再替源站挡着（原先每 5 分钟每个键只放行一次），读者的每个请求都会到源站。为此加了下一条的退避，源站不会把这些请求再逐个转给外部源。没接外部源的站点，响应照常带公共缓存头。
- 【稳定】**外部源刚刚没问成，30 秒内同一件事不再出网**（`SMV-SOURCE-014`）。服务层对外部源的每一类请求（按名字找主题、节点的缩放包、示例、往里一层、计数、按引用找主题）都一样：这一次没问成（回 `null` 或抛错），同一个键在 30 秒里不再出网，直接照那一次的样子回（`unavailable`，或图谱里标着「这次没取到」的那一部分），过后再问。原先每个请求都重新去问，外部源限流或故障时等于替它放大流量，源站的每个请求还要等到超时。
  这是不去问，不是缓存：只记在进程里（最多 500 个键），不进宿主缓存；多实例部署时每个实例各记各的。30 秒是固定的，没有设置项。计时跟服务的 `now` 选项走。受影响的写法：依赖「失败后立刻重试就会再出网」的代码或测试，要等 30 秒（或把 `now` 往后拨）。没取全的结果（`partial`）不在此列，照旧每次重取。
- 【稳定】**标签对应的主题被外部源明确回答「没有」时，标签图谱标成 `no_match`，不再标成 `unavailable`**（`SMV-SOURCE-015`）。比如编辑绑定的主题后来被对方撤掉了：原先这张图永远是 `unavailable`（读口永远 `no-store`，页面永远显示「这次没能连上」），而且每次都并发去取示例。现在是确定的结果：`external_match: 'no_match'`、`parent: null`、没有外部示例，读口照常带公共缓存头，不为这个主题取示例。`binding` 原样下发（仍指着那个主题），编辑可以据此改绑。外部源分不出「没有」的（没实现 `nodeLookup`）照旧。
  连带一处：标签图谱现在先问主题本身、再取示例（原先两样同时发），没有缓存时多等一个来回。
- 【稳定】**外部源明确回答「没有这个节点」时，节点图谱与计数回 `not_found`（读口 404），不再回 `unavailable`（503 加 `Retry-After`）**（`SMV-SOURCE-010`）。用随包的 OpenAlex 适配器时生效：对方对节点实体回 404 就是没有。引擎把这个编号记在自己的小缓存里（十分钟，最多 500 个，不进宿主缓存），其间同一个编号不再出网；原先每次请求都重新问。这个时长是固定的，不跟 `ttl` 或缓存设置走——把 `ttl.suggest` 设成 0 也照样分得出。
  要知道的一点：随包的适配器只看状态码。`baseUrl` 配错、或中间的网关与反向代理自己回的 404，也会被当成「没有这个节点」（读口回 404 而不是 503），十分钟后会再问、自己恢复；`docs/integration.md` 第 3 节写了这一条。对方出错、限流、超时仍是 `unavailable`，不记。自己实现的外部源没有实现下面的 `nodeLookup` 时，一切照旧。
  连带两处：节点图谱现在先问节点本身，再取示例与往里一层（原先三样同时发）——节点不存在时不再为它花示例那一次的额度，代价是没有缓存时多等一个来回；编辑确认绑定（`curate`）核实主题时，外部源分得出的，没问成回 `unavailable`（原先一律回 `not_found`），分不出的照旧。
- 【稳定】**兄弟的次序由服务层保证**（`SMV-SOURCE-011`）。README 的约定「兄弟按 `works_count` 从多到少，没有篇数的排最后」原先只在随包的 OpenAlex 适配器里做，自己实现的外部源交回什么次序就下发什么次序。现在服务层下发前统一排（篇数相同按 id）。用随包适配器的结果不变。
- 【稳定】**对外部源的请求失败时，日志不再带完整路径**（`SMV-SOURCE-012`）。原先日志的 `path` / `query` 字段是完整的请求路径，里面有读者在看的标签原文、节点编号、文献编号。现在换成 `route` 字段，只写请求的是哪一类（`/autocomplete/topics`、`/topics/:id`、`/works`）。按 `path` 字段做日志检索或告警的要改成 `route`。API key 原先就不在路径里。
- 【稳定】**社区记录与外部示例认同一篇时，也认别名**（`SMV-HOST-016`）。原先只认同 DOI 与「社区作品的主编号就是 OpenAlex 编号」；编号记在作品的 `aliases` 或名片的 `card.id` 里、而外部示例没有 DOI（或 DOI 对不上）时，同一篇会在图上出现两次。现在三处都认，别名里的 `doi:…` 也按同 DOI 认。`mergeCommunityRecords`、`mergeCommunityRecordsFromShards` 与服务层的 `tags_and_records` 走同一份规则。只有变成了记录的社区作品才算数。
  为此 `createCommunityPorts(...).articles.listArticles` 交回的每一行多了一个 `aliases` 数组（只用来认同一篇，不进记录）；自己实现社区端口的，行里带上 `aliases` 同样认，不带则与原先一样。
- 【稳定】**并进图谱的社区记录不再算进外部示例，也不再说成「只有站内文章」**（`SMV-HOST-017`）。`community.apply` 设成 `tags_and_records` 后，`presentEvidenceMap` 原先把社区记录数进 `external_count`，于是计数写成「外部文献只列了被引最多的 N 篇」（社区记录不是按被引取的，被引数是空的），图注带「示例不代表全体」，外部层没接上时还同时说「只有站内文章」。现在：
  `external_count` 只数外部文献库的示例；新字段 `community_count` 数社区记录；`counts_text` 里社区记录单独一句（「社区标注的记录 N 篇」），排在站内与外部之间；
  图上有社区记录时图注多一条 `community_annotated`（这个图注键原先就在契约里，图谱视图以前没用上），`sample_not_population` 只在真有外部示例时才带；
  图上有社区记录、外部层没接上时，提示从「只有站内文章，不是这个话题的全部研究。」换成「只有站内文章和社区标注的记录，没有外部文献库的示例，不是这个话题的全部研究。」；外部层这次没问成（`unavailable`）与外部文献库里没有对应主题（`no_match`）的那两句同样改成「下面只有站内文章和社区标注的记录」，绑定卡上的状态句（`binding.status_text`）与提示里的是同一句。
  图上没有社区记录时，文字一个字不变，只是视图多了 `community_count: 0`。下发的数据（`EvidenceMapData`，含 `onsite_only`）没有变，变的只是视图。拿 `external_count` 当「不是站内的都算」来用的页面，要改成 `external_count + community_count`。
- 【试行】**社区说没有的概念，模型换别名再建议也不进研究框架**（`SMV-FRAME-015`）。`studyFrameFromCommunity` 原先只挡与被否标签同键的建议：社区否了「methylphenidate」，模型建议概念表里同一概念的别名「MPH」，这篇仍被放进该概念的干预组；反过来否了别名、建议正名也一样。现在按概念表认：被否标签所属概念的正名与全部别名都挡，「vs 别名」同样挡。只挡同一个概念，上位、下位概念不连带；概念表里没有登记的别名引擎认不出，照旧按模型的说法进框架——别名由提供概念表的一方维护。受影响的只有「社区有 absent 裁决、模型建议又用了另一种写法」的作品：它们的框架里少了那一项，邻居与分组随之变。
- 【稳定】**`describeLadderGap` 的 `missing` 把上一级要求的字段写全**（`SMV-LADDER-006`）。原先只报一个字段：到信天翁图要方向、人数、准确的 p 值三样齐全的记录至少两条，提示却只说「还差 1 条带方向的记录」或「还差 2 条带人数的记录」，照着补了仍到不了。现在上一级要求几个字段就报几项。例：只有一条带方向的记录时，原先是 `[{ n, 2 }]`，现在是 `[{ direction, 1 }, { n, 2 }, { p_value, 2 }]`（这一条补人数和 p 值，另加一条三样齐全的）。到森林图现在总是报 `ci`（给已有点估计的那条补区间就到）；原先别的记录缺点估计的更多时会报成 `value`。数组元素的形状没变，只是可能不止一项；只取 `missing[0]` 的页面要改成全部显示。
  **条数怎么读**：算法挑缺得最少的那几条现有记录去补（不够的算新加的），每一项的 `count` 是「这几条里要补这一样的有几条」。几项说的是同一批记录：几样要补在同一条上，各项的条数不能相加，补在别的记录上也不算数（一条三样齐全、一条只有人数和 p 时是 `[{ direction, 1 }]`，方向要补在后一条上；另加一条只有方向的到不了）。这样补是最少的补法，测试对一两条记录的全部组合与一批混合记录穷举核对过。`missing` 里没有写是哪几条记录——要不要加可选字段指明，留给维护者定。
  `presentLadderGap` 的句子为此改了（内置中英文案 `ladder_next`、`ladder_missing`，键与占位符没变）：原先是「再好一级的图是信天翁图：还差 1 条带方向的记录、还差 2 条带人数的记录、还差 2 条带准确的 p 值的记录」，容易读成五条；现在是「再好一级的图是信天翁图。给缺得最少的几条记录补齐（几样要补在同一条记录上，现有的不够就新加）：方向 1 条、人数 2 条、准确的 p 值 2 条」。自己覆盖过这两句的不受影响，但建议照同样的意思改。
- 【稳定】**`normalizeTag` 把制表符、换行、回车当空白**（`SMV-TAG-004`）。原先这几个字符被当成控制字符直接删掉，`sleep<制表符>quality` 归一成 `sleepquality`，与 `sleep quality` 成了两个键（从表格粘贴标签时会碰到）。现在制表符、换行、回车、纵向制表、换页与 NEL（U+0085）折成一个空格，得到 `sleep quality`。**只有原文里含这几个字符的标签，键会变**；其余标签的键一个字不变。已经按旧键存下的断言、绑定、缓存若来自这样的原文，要按新键迁移或重算（查法：对存着的标签原文重新跑一遍 `normalizeTag`，与存着的键不同的就是）。把引擎版本算进打标签器版本哈希的平台，升级后哈希会变，这是预期的。词表打标签器比对正文用的归一原先就把这些字符当分隔，不受影响。
- 【稳定】**`workRefOfKey` 与 `parseWorkRef` 认短的 OpenAlex 编号**（`SMV-TAG-005`）。`normalizeWorkId` 认 `openalex:W1` 这样的键，`workRefOfKey` 却要求 `W` 后至少三位数字，对 `openalex:W1`、`openalex:W12` 回 `null`；`parseWorkRef('https://openalex.org/W1')` 认成普通链接。现在带 `openalex:` 前缀或 openalex.org 链接的，`W` 后有数字就认，与 `normalizeWorkId` 一致；`workRefOfKey` 同样。不带前缀、光写 `W12` 的仍然不当编号（至少三位数字才认），免得把短词当成论文。真实编号都很长，受影响的主要是测试夹具。

### 加了什么（都是可选的）
- 外部源端口 `ExternalEvidenceSource` 多一个可选方法 `nodeLookup(level, externalId)`：回 `{ kind: 'found', bundle }`、`{ kind: 'not_found' }` 或 `null`（这次没问成）。实现了它，服务层用它取缩放包（不再调 `nodeBundle`），并对不存在的节点回 `not_found`。`createOpenAlexSource` 交回的源实现了它。
- `createOpenAlexClient()` 交回的客户端多一个方法 `lookupNode(level, id)`（同上三种结果；类型 `OpenAlexNodeLookup`）。`fetchNodeBundle` 不变，404 与没问成仍然都回 `null`。
- 缓存端口 `EvidenceCache.get` 的约定放宽：未命中回 `undefined` 或 `null` 都行。
- `presentEvidenceMap` 的视图多一个字段 `community_count`（社区记录几篇）。词典的 `text` 多四句**可选**的文案：`community_count`、`onsite_only_community`、`external_unavailable_community`、`external_no_match_community`（中英文都自带）。自带整份词典、没有这四句的，回落到引擎自带的同语言文案，不用马上补。

### 文档与场景改对了（实现没变）
- `SMV-ROW-005` 与 `docs/integration.md` 第 9 节：原先写「宿主把最低核验档设成单人才会拿到一个人抄的数字」，缺省策略下不成立。平台按缺省策略（数字要盲复录）裁决时，一个人抄的行是「待定」，待定的行哪一档都拿不到，`single` 与 `double` 效果相同；只有平台关掉盲复录要求（`policy.row.require_re_extraction: false`）、这一行经别人认可成立时，`single` 才多拿到数字。场景、接入指南与设置项 `community.minVerification` 的说明文字（中英文）都照实改了，并加了一个从裁决走到端口的测试钉住。
- `SMV-INTAKE-003` 与 `docs/tags.md`：原先写「自报显著性与 p 值或区间矛盾时标记」。实际两种比对都是拿去和 95% 区间比（`claim_conflicts_ci`、`p_conflicts_ci`）；没有区间时，自报显著性不和 p 值比对，不多标记。场景与文档照实收窄，加了测试钉住。要不要加「自报显著性对 p 值」这一种标记，是加一个问题码的契约改动，留给维护者定。
- 比例裁决的算例重算了（`SMV-QUORUM-010`）。`docs/tagging.md` 第 9 节与 Wiki「社区标注平台」的算例里，有几条把单个反对者算进了人数，与同页写的挑战规则（反对不足 2 人不入人数）相矛盾：
  1:1 原先写「争议」，按缺省规则是「待定」（人数 1，区间 [0.378, 1]）；3:1 原先写「[0.433, 0.922] 争议」，实际是「[0.646, 1] 成立」；4:1 结论没错，区间从 [0.514, 0.938] 改成 [0.709, 1]。
  「有 1 人反对时所需总人数 0.80 → 5、0.90 → 7、0.95 → 8」也是同一个错：一个人反对不入人数，需要的支持人数与一致同意时相同。这一列改成「有 2 人反对时所需总人数」：8、9、11。
  裁决的实现一个字没动；测试现在把两处算例逐个按缺省规则重算，文档再写错会红。
- `docs/charts.md` 的图种菜单例子：注释原先写洛伦兹也回 `needs_more_onsite`，实际 4 个桶时回 `too_few_buckets`（至少 5 个桶，形状上的毛病先报）。注释改对了，加了测试钉住。
- `SMV-TAG-005` 的场景收窄了：原先写「账本认可的作品键都能反解」，说宽了——能反解成引用的只有 DOI、OpenAlex 编号、PubMed 编号三种；账本还认的其他写法（`<来源>:<编号>`、超过 9 位的 pmid）`workRefOfKey` 回 `null`，一直如此。场景照实改了，测试补了这条边界。
- 标签长度的两道上限写明了（`SMV-TAG-006`）。`docs/integration.md` 第 11 节原先只写「`tag` 参数最长 200 个字符」；实际还有一道：归一后最长 100 个字符（`TAG_MAX_LENGTH`），所以 101 到 200 个字符的普通标签一直回 400。现行行为没变，只是写明并加了测试。
- `docs/integration.md` 的示例改到配上宿主占位后通得过严格的类型检查（`SMV-HYGIENE-013`）：第 10 节原先在 `if (!read.ok) { }` 之后直接读 `read.value`（编译不过，照抄运行在契约版本对不上时会抛），现在包成一个函数，不成立就返回；
  第 9 节 `saveSnapshot(r.snapshot)` 前补了非空判断（`status` 是 `updated` 时快照一定非空，但类型上没有表达）；第 4 节服务端组件删掉了没用上的 `presentChartMenu` 引入，另加一段说明图种可用性从哪拿（`getTagCounts().data.availability[维度]`，不在研究图谱的数据上）。
- 两份 README「怎么装、怎么用」开头加了一段不连网、存成文件就能跑的最小例子，ES 模块与 CommonJS 两种写法都给了（`SMV-HYGIENE-012`）；原来那两段标明是示意、不能原样运行，并指到接入指南第 1 节（文章行的形状）与第 12 节。
  这段例子由测试从 README 里原样取出来运行，安装包闸再从打好的安装包里按两种模块写法各跑一遍。
- `docs/integration.md` 第 12 节加了外部索引一侧的离线例子（`SMV-SOURCE-013`）：一组最小的假响应（候选主题、主题实体、列表、分组计数）与记额度的响应头 `x-ratelimit-credits-used`，原先只装包的接入方要凭对方的公开接口去猜。测试把这段原样取出来运行。

### 仓内
- `src/` 内部整理，不改导出、不改行为：
  - `src/community.ts`：刷新里取文件、解析 JSON 与逐行 JSON、取附带文件这几段，抽成模块内的 `makeLoader`、`parseJson`、`parseJsonLines`、`fetchExtras`；
  - `src/frames.ts`：整池对齐与逐个种子对齐各写了一遍的「算不算常见」判断，合成模块内的 `shareTests`；
  - `src/present.ts`：取图种短名的写法原先有三处，合成模块内的 `viewShortName`；
  - `src/tagging.ts`：两处一样的空计数，合成模块内的 `emptyDropped`；
  - `src/doi.ts`：`hash32` 不再从这个文件导出。它从来不在五个入口的导出里，仓内也只有这个文件自己用；直接从 `src/doi.ts` 引它的拷贝要改（本来就不该依赖没从入口导出的东西）；
  - `src/openalex.ts`、`src/openalex-counts.ts`：内部的参数类型写成 `OpenAlexNodeLevel`。`OpenAlexLevel` 仍然导出，是它的别名。
- 同一规则只留一处（`SMV-READABILITY-010`），不改导出、不改行为，四份快照零差异：
  - 新文件 `src/small-corpus.ts`：「记录太少」这条图注限定只在这里判，站内计数、证据与缺口图、共现图与研究图谱的视图都调它。`SMALL_CORPUS` 定义搬到这里并改成引用 `MIN_N_FOR_SHARE`（值仍是 30），仍由 `src/onsite.ts` 转出，从入口引它的写法不用改；
  - 新文件 `src/latest-per-actor.ts`：表态的人怎么拼成键、同一个人的两条谁更晚、怎么留下更晚的那条。`src/ledger.ts` 与 `src/community.ts` 原先各写一份，现在都调这一份；
  - 新文件 `src/effect-traits.ts`：每种效应量在一句汇总里至少印几位小数、可以配哪几类结局，一张以契约的度量联合为键的表——契约加了一种度量而表里没填，类型检查失败。原先前一样写在 `src/present.ts`、后一样写在 `src/synthesis.ts` 的函数里，编译器都不提醒。`effectDecimals` 的函数体搬到这个文件，仍由 `src/present.ts` 转出；
  - `src/synthesis.ts`：可以进数值合成的五种研究设计提成文件顶上的具名常量 `POOLABLE_DESIGNS`（模块内）。
  三个新文件都不直接进 `index.ts`，除上面两个照旧转出的名字外都是内部实现，接入方不要依赖。结构闸预算里「不止一处的规则」从六条减到两条（剩读口路径的字面量与外部节点编号的格式）。
- 词典按主题拆成小文件，中英放在一起（`SMV-READABILITY-011`），不改导出、不改行为，四份快照零差异——两本词典的键、键序、每一句话逐字不变：
  - `src/messages.ts` 只剩逐名转出（导出的十个名字不变，从入口或从这个文件引的写法都不用改）；
  - 新目录 `src/messages/`：`catalog.ts` 是词典的类型；`sections/` 13 个文件放各节、`text/` 11 个文件放模板句，每个文件一个主题，同一组键中文在上、英文紧跟在下（原先两种语言相隔四百多行）；`builtin.ts` 按原来的键序把各片拼成中英两本；`format.ts` 是 `mergeMessages`、`formatMessage`、`placeholders`，函数体原样搬；
  - 内置词典里契约标成可选的节与句子（研究框架那几节、社区记录的几句）现在漏写一种语言类型检查会失败；自己写整本词典的宿主不受影响，可选的照旧可以不写；
  - 结构闸加一条不设预算的检查：`src/messages/` 下每个文件不超过 250 行代码，`sections/` 与 `text/` 下每个文件导出的都得是成对的 `{ zh, en }`，两边的值要么直接写成对象、要么是同一个文件里写成对象的常量，除了 `import type` 不许引别的文件（不然两种语言可以各放进一个单语言的文件）。
  - 内置的两本词典现在是模块顶层的两次调用拼出来的，都标了 `/* @__PURE__ */`：接入方只从主入口引一个与词典无关的函数时，打包器照旧能把整本词典摇掉（不标的话，同一段接入方代码用 esbuild 打出来会从约 23 KB 变成约 135 KB）。产物闸（`scripts/check-dist.mjs`）加了一条钉着：只引 `formatMessage` 的包里不许有词典的文案。
  - 补了两例特征测试：`getMessages` 认语言标签不分大小写、`placeholders` 对同名占位符只列一次（都是原有行为，原先没有测试钉着）。
  `src/messages/` 下的文件都是内部实现，接入方不要直接引。结构闸预算里超长文件从 7 个减到 6 个、没拆的门面从 4 个减到 3 个、超宽行从 157 行减到 139 行。
- OpenAlex 适配器按职责拆开（`SMV-READABILITY-012`），不改导出、不改行为，四份快照零差异——`scholar-meta/openalex` 导出的 22 个名字、每个函数的签名、每条日志的文字、请求的先后都不变：
  - `src/openalex.ts` 只留传输：拼地址、带 key、超时、429 退避、每日额度的计数，以及外部源这一侧唯一调 `fetch` 的地方。发请求的 `getJson` 从 `createOpenAlexClient` 的闭包里提到了文件顶层，额度的计数从闭包变量改成每造一个客户端新建一份的状态对象（仍是每个客户端一份）；
  - 新文件，都把传输当参数收、自己不出网：`src/openalex-types.ts`（共用类型）、`src/openalex-taxonomy.ts`（主题树：缩放阶梯、兄弟、往里一层）、`src/openalex-candidates.ts`（标签与一批 DOI 对到主题）、`src/openalex-works.ts`（示例作品、单篇名片、按标题找）、`src/openalex-group-by.ts`（分组计数与作品数两种查询）、`src/openalex-client.ts`（客户端的方法表，`OpenAlexClient` 的类型由它推出）、`src/openalex-source.ts`（客户端 → 外部源端口）；`src/openalex-meta.ts` 多了三个共用的小工具；
  - `src/openalex-counts.ts` 的 `fetchEvidenceCounts` 从一个 158 行的函数拆成排任务、限并发执行、算格子、取交集几段，发出去的查询与次序不变；
  - `src/openalex.ts` 头注里按日期记的实测成本搬到 `docs/integration.md` 第 7 节「外部源的实测成本」；
  - 结构闸加一条不设预算的检查：`src/` 的文件之间引用不成环，只引类型的也算（原先 `openalex.ts` 与 `openalex-counts.ts` 之间有一条：前者引后者的函数，后者回头引前者的类型）；
  - 补了两例特征测试：同一份选项造出的两个客户端各记各的额度、过了 UTC 午夜计数清零（都是原有行为，原先没有测试钉着）。
  新的 `src/openalex-*.ts` 都是内部实现，接入方仍只从 `scholar-meta/openalex` 引。结构闸预算里超长函数从 9 个减到 7 个、超长文件从 6 个减到 5 个、超宽行从 139 行减到 132 行。
- 服务门面拆成显式上下文加平铺的文件（`SMV-READABILITY-013`、`SMV-READABILITY-014`），不改导出、不改行为，四份快照零差异——`scholar-meta/service` 导出的名字与签名、缓存键（`sm1` 前缀与各段的次序）、每条日志的文字、三层配置谁盖谁、每次请求现读设置的时机、对端口的调用先后都不变：
  - `src/service.ts` 只做两件事：建上下文、把十个方法逐个接上（`createEvidenceService` 从 559 行到 15 行）；对外的类型与常量逐名转出，从入口或从这个文件引的写法都不用改；
  - 新文件：`src/service-api.ts`（对外的类型、`DEFAULT_TTL`、`isValidNodeId`，只被引、不回头引）、`src/service-config.ts`（后台设置 > 代码选项 > 缺省值的合成）、`src/service-cache.ts`（缓存键、读 → 取 → 写回、并发合并、没问成之后的退避）、`src/service-context.ts`（上下文的类型与建法、每个方法共用的兜底）、`src/service-records.ts`（站内记录、社区记录、绑定表、确定性评级）、`src/service-external.ts`（向外部源取数的四条路，都走缓存）、`src/service-read.ts`（读者用的六个方法）、`src/service-bindings.ts`（编辑与作者用的四个方法）；
  - 原先靠闭包共享的变量（端口、时钟、日志、配置、几份缓存）现在挂在一个写明类型的 `ServiceContext` 上，每个方法是一个单独的函数、第一个参数就是它；方法体原样搬，只在开头把要用的几样从上下文里取出来，调辅助函数时多传一个上下文；
  - 缓存读写与配置合成各有了不构造服务的直接测试（「没问成不写回」「并发只取一次」「退避」「三层谁盖谁」「每次取都是现读」），另有一组测试核对「服务上的方法名单＝两个方法文件导出的函数名单」。
  新的 `src/service-*.ts` 都是内部实现，接入方仍只从 `scholar-meta/service` 引。结构闸预算里超长函数从 7 个减到 6 个、超长文件从 5 个减到 4 个、超宽行从 132 行减到 129 行。
- 读口的路由表合成一份，服务端读口改成分发表（`SMV-READABILITY-015`、`SMV-READABILITY-016`），不改导出、不改行为，四份快照零差异——`EVIDENCE_ROUTES` 与 `EVIDENCE_CLIENT_ROUTES` 两个名字与值、每条读口的状态码与缓存头、检查的先后（先方法、再地址、再读设置、再看开关、再验参数）、调服务方法时传的实参、日志的文字都不变：
  - 新文件 `src/routes.ts`：路由名到路径的那张表，全仓只这一处写路径的字面量，不引任何别的文件；`src/http.ts` 以 `EVIDENCE_ROUTES`（连同类型 `EvidenceRoute`）、`src/client.ts` 以 `EVIDENCE_CLIENT_ROUTES` 转出同一份。**值没变，但两个名字现在指着同一个对象**（原先是两个内容相同的对象）：把 `src/` 原样拷走编译的接入方，如果拿其中一个当可改的表去改，另一个会跟着变；装包用的接入方不受影响（五个入口各自打包，各有一份）；
  - 新文件 `src/http-routes.ts`：以路由名为键的分发表 `READ_ROUTES`，每条读口一行——后台用哪个开关关它、谁验参数并调服务；四个处理函数与取参数的小函数（`tag`、`level`、`id`、整数）是从 `createEvidenceHandler` 里原样搬出来的。`src/http.ts` 只留方法、地址、前缀、读设置、缓存头与兜底的 500，不再有按路由的 `switch` 与另一张开关表（`createEvidenceHandler` 从 67 行到 36 行）；
  - 客户端按路由名取路径与验形函数（`src/client.ts` 里一张以路由名为键的验形表），请求、错误分类与验形的那段原样不动；新旧两个工厂的方法签名仍是手写的；
  - `src/manifest.ts`（主入口里）原先为了拿路由表在运行时引了 `src/client.ts`，现在引 `src/routes.ts`；`src/features.ts` 里读口名字的联合改成引路由表的类型；
  - 加一条读口＝路由表加一行、分发表加一行加一个处理函数、验形表加一行：漏了后两样，类型检查不过（测试里真的把路由表换成多一条的版本编一遍）；
  - 结构闸原有的「读口路径的字面量只许一处」收紧成「只许写在 `src/routes.ts`」，写在别的文件里只有一处也失败，这一条不收预算。闸认的是「键: '/路径'」这种写法（一行一个键或同一行写完的对象都算）；不是某个键的值、直接当字符串用的路径它查不到，要靠评审；
  - 先补了一组特征测试（`test/http-dispatch.test.ts`，72 例，对着没改的 `src/` 就是绿的；其中 10 例是评审后补的：编号的大小写与标签两头的空白原样传给服务、路径中间的双斜杠回 404、整数参数超过四位数字回 400）：每条路径用什么实参调服务的哪个方法、参数越界回 400 且不调服务、路径只认整段、方法不对时不读设置、关掉的读口先回 404 不看参数、读设置失败按缺省值来、每个方法抛错时日志里记的路径。
  `src/routes.ts` 与 `src/http-routes.ts` 都是内部实现，接入方仍只从 `scholar-meta/http` 与 `scholar-meta/client` 引。结构闸预算里「不止一处的规则」从 2 条减到 1 条，超宽行从 129 行减到 128 行。
- 社区模块拆开（`SMV-READABILITY-017`、`SMV-READABILITY-018`），不改导出、不改行为，四份快照零差异——裁决的结论与排序、问题清单的先后、读出来的对象里键的先后、存储写入的先后（先写分片、后换索引、下次才清旧键）都不变：
  - `src/community.ts` 只剩逐名转出（从 1123 行代码到 17 行），从入口或从这个文件引的写法都不用改；
  - 新文件：`src/community-decide.ts`（裁决规则、盲复录比对、竞争值、概念解析）、`src/community-export.ts`（导出验形）、`src/community-ports.ts`（把导出装成宿主端口）、`src/community-refresh.ts`（整份快照的拉取与合并）、`src/community-shards.ts`（分片存储）、`src/community-shared.ts`（几个文件共用的四个小件）。本节第一条说的 `makeLoader` 等几个函数现在在 `src/community-refresh.ts`；
  - 一个标注对象的裁决从一个 144 行的函数拆成六个有名字的函数：筛资格、每人最新立场、复录比对、计票、定状态、挂问题，主函数按这个次序逐个调；
  - 读清单、作品、裁决改成各有一张读取表，类型的每个字段（可选的也算）各写一个读法：契约给这三种类型加了字段而表里没写，类型检查失败（测试里真的编一遍）；
  - 分片的增量刷新拆成四段（清掉上次留下的、读清单、逐片收集、写存储），`createCommunityPorts` 的三个端口各是一个顶层函数；
  - 补了七例特征测试：`records()` 的取数时间与数字出处、按作品键取结果行（一例注明「现状：」，看着不像本意）、没删掉的待清理键在写索引时一直带着、研究编号先认编辑层断言给的、宿主的选项是类实例且哈希方法用到 `this` 时分片照样刷新成功（都是原有行为，原先没有测试钉着）。
  新的 `src/community-*.ts` 都是内部实现，接入方仍只从 `scholar-meta` 引。读一份大导出时验形这一步比原来慢一成上下（2 万篇约 68 → 74 毫秒），整次刷新量不出差别。结构闸预算里超长函数从 6 个减到 3 个、超长文件从 4 个减到 3 个、没拆的门面从 3 个减到 2 个、超宽行从 128 行减到 107 行。
- 站内层拆开（`SMV-READABILITY-019`），不改导出、不改行为，四份快照零差异——问题清单的条目与先后、记录里键的先后都不变：
  - `src/onsite.ts` 只剩逐名转出（从 597 行代码到 11 行），从入口或从这个文件引的写法都不用改；
  - 新文件：`src/onsite-article.ts`（输入形状与几个缺省值）、`src/onsite-intake.ts`（验形与审阅门）、`src/onsite-counts.ts`（维度表、计数、证据与缺口图、共现图、记录之间的边、整层组装）；
  - `intakeArticle` 从一个 164 行的函数拆成每个字段一个检查函数，加一张顺序表 `FIELD_CHECKS`，表的行序就是问题清单的先后。多收一个字段只用往里加，别的字段的检查函数不动；写了检查函数没放进表，测试会红。
  新的 `src/onsite-*.ts` 都是内部实现，接入方仍只从 `scholar-meta` 引。结构闸预算里超长函数从 3 个减到 2 个、超长文件从 3 个减到 2 个、没拆的门面从 2 个减到 1 个、超宽行从 107 行减到 105 行。
- 标签账本与研究框架拆开（`SMV-READABILITY-020`、`021`），不改导出、不改行为，四份快照零差异：
  - `src/ledger.ts` 只留裁决、写入闸、修改申请的规则（纯函数）；存储端口、内存实现与门面 `createTagLedger` 搬到新文件 `src/ledger-store.ts`，读、写、申请的每个操作是一个顶层函数，第一个参数是写明类型的上下文；
  - `src/frames.ts` 里概念词表的索引与校验搬到 `src/frames-vocabulary.ts`，认研究设计的写法表搬到 `src/frames-design.ts`；一篇作品进哪一圈只写在 `ringOf` 一个函数里，整池提速用的倒排索引另成一段；
  - 结构闸多一条：因为性能不拆的函数可以在预算的 `exceptions` 里登记，但要写明原因与量出来的基准数据，少一样就失败。今天一条都没有；
  - 补了十例特征测试（都是原有行为；其中三例是评审后补的：模型建议按调用方给的层级写入、同一次写入里重复的标签按最后一次出现的位置排、概念的名字英文优先）：账本门面的每个操作都用上策略与所涉作品，分圈的三个条件各自少一半就不算。
  从入口引的写法不用改；新文件都是内部实现。结构闸预算里超长函数从 2 个减到 0 个、超长文件从 2 个减到 1 个、超宽行从 105 行减到 98 行。
- 类型面的比对不再印编译器给成员起的内部编号（`SMV-READABILITY-023`）：`scripts/compare-surface.mjs` 原先把 `__@iterator@24` 连编号一起印，编号随装载先后变，同一份代码换个装法就报一行假差异。现在印成 `__@iterator`。类型面快照因此重录了一行（`FRAME_PRIMARY_HINTS`），只去掉编号，类型没有变。
- 变更记录里行为变化与破坏性改动的每一条要标【稳定】或【试行】，缺标记测试会红（`SMV-HYGIENE-018`）；0.6.15 及更早的不补标。
- `docs/architecture.md` 的扩展点表重写：每一样要改哪几个文件、漏了哪一处什么会红、哪几处没有检查会提醒，照实际加一遍的结果写；多列了读口与内置语言两行。
- 结构闸的函数行数（80）、文件行数（400）与门面三条改成硬上限，没有预算可记（`SMV-READABILITY-003`、`004`、`008`）。唯一的口子是因为性能不拆的函数：在预算文件的 `exceptions` 里写行数、原因与基准数据，照样只许变短（`SMV-READABILITY-020`），现在一条都没有。超宽行（97 行）与外部节点编号的格式（3 处）仍记在预算里，只减不增。
- 结构闸补了两个漏洞，本仓现状没有违例：
  - 推上主干之后也拦得住放宽预算（`SMV-READABILITY-024`）：CI 原先拿 `origin/main` 比，推主干时那就是刚推的提交、自己比自己。现在工作流取全部历史，推送时拿最近一次检查通过的提交、PR 时拿它的基线提交比，所以放宽之后再推一个无关的提交也不会变绿；取不到时照旧跳过并说明；
  - 预算里的数写成别的东西（文字、空值）直接失败：原先比大小永远是假，等于没查；
  - 读口路径直接当字符串写也查得到（`SMV-READABILITY-016`）：原先只认写成某个键的值，``fetch(`${base}/map`)`` 这种最自然的写法漏过。现在按路由表里的值找整段就是这条路径的字符串。
- 视图按界面拆开（`SMV-READABILITY-022`），不改导出、不改行为，四份快照零差异：
  - `src/present.ts` 只剩逐名转出（74 个名字不变，从入口或从这个文件引的写法都不用改）；
  - 新目录 `src/present/`，14 个文件：共用底座 `context.ts`（语言与词典、数字与日期的写法、图注与脚注），一类界面一个文件的 `series`、`view`、`appraisal`、`binding`、`map`、`works`、`citation`、`tag-graph`、`settings`、`ledger`、`community`、`quality`、`frames`。视图的类型与算它的函数在同一个文件里；函数体原样搬，一个字没改。
  `src/present/` 下的文件都是内部实现，接入方不要直接引。结构闸预算里超长文件与没拆的门面都清零，超宽行从 98 行减到 97 行。
- `package.json` 多了一个 `jest` 键（测试配置，原先在仓根的 `jest.config.js`）与两个脚本 `wiki`、`check:wiki`（见下）。这些不影响装包的人，但 `package.json` 随包发出，所以写明。
- 演示页：第二页（一个研究量了好几样东西时怎么摆）原先的 HTML 壳与样式是写在打包脚本里的一行字符串，现在有自己的壳 `demo/synthesis.html`，与主页共用 `demo/style.css` 和同一套建元素的函数；内容安全策略也与主页对齐（多禁了表单提交，放行了内联数据图）。页面上的字与表没有换数据，样子跟着主页的样式走。`scripts/build-demo.mjs` 两页走同一个函数，哪一页的壳缺占位都会报错。
- 产物闸与安装包闸换了分工：`scripts/check-dist.mjs` 不再逐个核对导出名，只查五个入口的四种产物文件都在、CommonJS 与 ESM 都加载得起来、浏览器入口的产物里没有服务端代码；导出名改由 `scripts/check-package.mjs` 在装好的包上核对，CommonJS 与 ESM 两份消费者各核一遍同一张名单（原来核对的名字都在这张名单里）。
- `docs/charts.md` 加了一张表：证据阶梯每一层要什么条件，以及汇总菱形的条件与它查不了的事（内容来自被删的旧使用页）。
- 安装包里不再带 `docs/wiki/agent-index.json` 与 `docs/wiki/agent-index.md`：它们是旧一代路由工具 `tools/wiki_route.py` 的生成物，工具与生成物一起删了（约 21 万字节）。路由快照只剩 `tools/wiki.py` 写的 `docs/wiki/route-index.*`；旧工具守的五件事（声明挪行、缺失或重复、错锚点被拒、未知问题不猜、快照漂移与换行可移植）改在 `tools/test_wiki_route.py` 里对 `wiki.py` 断言。原来的 `python tools/wiki_route.py "…"` 改用 `python tools/wiki.py query "…"`。
- 删了 2026-10 一次 Wiki 验收留下的四个 `docs/wiki/quality-*.json` 与验收页：结构与导航分数由 CI 每次现算，不再另存一份去比。去掉的是两道比对——保存分数的逐字比对、七张图的渲染回执哈希；图改了以后不再有测试提醒重新渲染，测试只钉两页的图数（6 与 1）。`wiki.py` 的上游出处与升级办法挪到了 Wiki 的工程入口页。
- 新增 `pnpm wiki`（重建路由快照，再跑 Wiki 的检查）与 `pnpm check:wiki`（只检查、不重建，CI 跑这一条）；`pnpm check` 仍不带 Wiki 检查。
- 删了两张没人引用的截图（`.github/images/explore-*.png`）与两页一次性的 Wiki 演练记录。
- Wiki 删了一批页，使用说明只留一套：
  - 七篇旧使用页（`Quick-start`、`Architecture`、`Evidence-and-charts`、`Integration-and-API`、`Settings-and-external-data`、`Tags-and-ledger`、`Troubleshooting-and-maintenance`）。怎么用只看 README 加 `docs/` 下五篇专题；专题里原先没有的内容并进了 `docs/integration.md` 与 `docs/charts.md`，现有的节号没有动。
  - `Handoff`：本地怎么搭等内容并进了 `Project-status`；`TODO` 只留没做完的条目。
  - `OpenAlex-contract-2026-10`：并进了 `Provider-contract-matrix`。
  - 文件名带年月的三页记录（`Development-verification-2026-10`、`Development-verification-2026-11`、`Engineering-research-2026-10`）、`Interface-improvement-plan`，以及 `docs/wiki/openalex-live-receipt.json`。`docs/wiki/` 的文件名从此不带年月。
  链到这些页的地方（Wiki 首页、侧栏、路由清单、两份 README）都已改指留下的页。接入方若在自己的文档里链过上面任何一页，要改链接；安装包里 `docs/wiki/` 下的文件相应少了。
- 工具链：jest 的配置从仓根的 `jest.config.js` 挪进了 `package.json`；`SECURITY.md` 从仓根挪到 `.github/`。仓根的文件从 18 个减到 16 个。测试里重复的夹具收进了 `test/fixtures.ts`。
- 新增仓库卫生检查（`spec/hygiene.feature` 的 `SMV-HYGIENE-001` – `SMV-HYGIENE-011`，测试在 `test/repo-hygiene.test.ts`，随 `pnpm test` 跑）：
  仓根的文件不超过 16 个；仓根的每个文件与目录都登记在新页 `docs/wiki/Repository-map.md` 的表里（是什么、谁读），没登记的新文件让测试失败，表里登记了却已经不在的也失败；
  仓里的每张图片都有文档引用；`docs/` 下每一页都能从 Wiki 首页或 README 一步点到（首页为此新链了 14 页，其中 11 页原先从首页和 README 都点不到）；全仓 Markdown 的相对链接没有断的（行内链接、HTML 的 `src` / `href`、引用式链接都查）；`docs/wiki/` 的文件名不带年月或年加季度；状态页写的包版本等于 `package.json` 的版本；
  路由清单每条路由指向的文档、源码与测试文件都存在，`docs/wiki/` 下每一页都被某条路由或首页收录；`scripts/` 顶层每个文件都被 `package.json` 的脚本、工作流或另一个有人调用的脚本当作命令调用（解释器后面跟着它的路径；只在注释里提到、或只列在工作流的触发路径里的不算）——两个实测脚本（`bench-frame-pool.mjs`、`bench-community-shards.mjs`）是特意手动跑的，登记在仓库地图的手动表里。
  「存在」按 git 的文件清单判（已跟踪的，加上没被忽略的新文件），不看本机磁盘：链到只在本机有的文件（`local/`、`dist/`、`node_modules/`）算断链。因为没被忽略的新文件都算数，`.gitignore` 补了常见的本机杂物（`.DS_Store`、`Thumbs.db`、`.vscode/`、`.idea/`、编辑器的交换文件与备份文件），免得它们让本机的检查失败。
  这些检查只看文件在不在、链没链上、登没登记，不看内容对不对，也不查锚点与外部链接。发版时改了 `package.json` 的版本，状态页里的包版本要一起改，再跑 `pnpm wiki` 重建路由索引，否则检查会失败（CONTRIBUTING 第七节的发版步骤已补上这一步）。
- 路由清单加了一条 `repo-hygiene`（指向仓库地图与上面的测试）。
- 新增内部检查（`spec/readability.feature` 的 `SMV-READABILITY-001`、`SMV-READABILITY-002`），为之后整理 `src/` 先钉住现状，不改导出、不改行为：
  `test/type-surface.test.ts` 把五个入口导出的每个名字钉进快照，运行时的值与只在类型里有的名字都算（共 534 个；原有的公开接口快照只看得见运行时的值），一行印名字与它展开一层之后的样子，按结构印：能调用的值印完整签名（参数名、参数类型、返回类型），别的值印类型（常量表印出每个字面量），类型印展开后的内容（对象类型印「成员: 类型」，联合印成员；`interface` 与 `type` 一样看待）。所以参数或成员的类型变了、联合多了少了成员、常量表丢了 `as const` 都会红；`interface` 与等价的对象类型别名互换、`function` 与等价的箭头函数互换、联合成员换次序、声明换文件不红。认不出的等价改写有两种（照样红）：成员的类型从有名字的类型换成逐字相同的匿名写法；可选成员写不写 `| undefined`。
  `test/messages-keys.test.ts` 查中英两本词典的键集合相同，点得出是哪一个键、只在哪一本里；整理词典期间另有一份整串快照钉着键序与每一句话（共 1220 句），拆完后已删，改文案不用再重录。
  类型面快照变了，等于公开接口变了，与另外两份快照一样要在这里写明。
  新脚本 `scripts/compare-surface.mjs` 比两个提交（或一个提交与工作区）的类型面与词典，搬文件时手动跑，不进 `pnpm check`；路由清单加了一条 `surface-pin`。
  另一份手动脚本 `scripts/compare-test-names.mjs` 比用例全名：先 `--write <文件>` 录一份基线，之后拿基线比，基线里有的用例少一条就失败（按名字比，不含文件路径）。
- 两道边界闸改成跟着源码长（`SMV-HYGIENE-014` – `SMV-HYGIENE-017`），不改 `src/`、不改原有报错文字：
  `scripts/check-boundary.sh` 查 `fetch` 时查整个 `src/`（原先只看顶层一层），允许名单仍只有 `src/openalex.ts` 与 `src/client.ts`，子目录里同名的文件不算；
  `scripts/check-entry-graph.mjs` 的服务端模块改成按文件名认（`service`、`openalex`、`http` 三个入口，加名字以 `service-`、`openalex-`、`http-` 开头的文件，放在哪一层都算），原先是写死的五个文件，认出来的还是那五个；
  另加两样检查：`src/` 里不许有运行时循环引用（只引类型的不算），子目录里不放 `index.ts`。现在的 `src/` 两样都没有。
  这道闸认引用改成从语法树里取，不再用正则：动态 `import()`、`require()`、花括号里的注释带引号的写法都认得出；`import type`、`export type … from`、花括号里每个名字都带 `type` 的不算运行时引用，挨着别的语句也不会认错。`import { A } from` 而 `A` 其实只当类型用的，仍按运行时算（偏严）。
  把 `src/` 原样拷走、并自己跑这两道闸的接入方：新文件起名以这三个前缀开头就会被当成服务端模块，浏览器入口引到它闸会失败。
- 新增结构闸 `scripts/check-structure.mjs`（`SMV-READABILITY-003` – `SMV-READABILITY-009`），接进 `pnpm check`（单跑 `pnpm check:structure`），不改 `src/`：
  `src/` 里的函数不超过 80 行、文件的代码行（空行与纯注释行不算）不超过 400 行、没有超过 160 列的行（按字符数，一个汉字算一列）；契约文件 `src/types.ts` 不计入后两样。
  今天超标的记在预算 `scripts/structure/budget.json` 里：超长函数 9 个、超长文件 7 个、超宽行 159 行（14 个文件）。预算必须与实测完全一致——超了失败，拆短之后不把预算改小也失败，所以清单只会变短；`--write` 只收紧、不放宽。
  另查两样：登记过的六条规则（比例的最小分母、「记录太少」由谁判、两条表态谁更晚、表态的人怎么拼成键、读口路径的字面量、外部节点编号的格式）各只许定义一处，今天都不止一处，处数记在预算里只许减；
  定为门面的四个文件（`present`、`messages`、`community`、`onsite`）拆完后只许有 `export { … } from`，今天都还没拆；预算里记着每个文件还有几条别的语句，只许减。
  预算自己也不许放宽：闸拿它与基线（缺省是 `origin/main` 上的那一份，环境变量 `STRUCTURE_BASE` 可以换一个提交）逐项比，哪一项变大、多出基线里没有的条目、或把预算删了重新量，都失败；新建预算要带 `--init`，仓里已经有过预算就拒绝。搬家或改名的超长项在预算的 `moved` 里登记「新键 → 基线里的旧键」，新的不许比旧的大。没有基线可比时（不是 git 仓、取不到那个提交、基线里还没有预算）这一步跳过并在输出里说明；推上主干之后 CI 里的 `origin/main` 就是刚推的提交，所以这一步靠推送前的本机 `pnpm check` 拦。
  闸按登记的写法认「同一规则」，换一种写法抄第二份认不出来；`moved` 里写的「从哪搬来」是不是真的，闸只核数字不变大，靠评审。路由清单加了一条 `structure-gate`。
  把 `src/` 原样拷走的接入方不受影响（闸不在安装包里）；在本仓提交代码的人：新写的函数、文件与行没有豁免。
- 只加测试，不改 `src/`、不加场景：给之后要拆的几段长函数补了特征测试（138 例，钉的是现在的行为，其中 9 处看着不像本意的也照样钉住，注以「现状：」开头）——
  入库验形问题清单的先后（`test/onsite-intake-order.test.ts`）、社区裁决里一个 subject 怎么判（`test/community-decide.test.ts`）、读社区导出时对不成形输入的处理（`test/community-read.test.ts`）、
  分片增量刷新各段的先后与服务缓存的键、时长、先后（加在 `test/community-shards.test.ts`、`test/service.test.ts` 里），以及 `src/effects.ts`、`src/url.ts`、`src/orthography.ts`、`src/community-records.ts`、`bindingBadge` 的直接测试。
  标签账本（`src/ledger.ts`）的 36 个用例从 `test/tagging.test.ts`、`test/community.test.ts` 整块搬到新文件 `test/ledger.test.ts`，块内没有改；追溯表里这些场景的「文件」一栏跟着变了，路由清单里账本那几条的测试命令改指新文件。
  评审做行为变异后漏掉的两处各补一例（策略不写独立性门槛时仍只收编辑层；标签原文超过 200 个字符时归一后再短也不收）；`test/openalex.test.ts` 里一个用例的名字原先带当次运行的时刻，改成写死的标签，用例全名每次运行都相同。

## 0.6.15（2026-12-23）

契约（`src/types.ts`）没变，`EVIDENCE_CONTRACT_VERSION` 仍是 0.6.11。公开接口加了两个函数与两个类型，见下面「新增」（接口快照多两行，行为快照没动）；行为变了两处，见「行为变化」；其余只有仓内的东西。

### 新增
- `checkCommunityShards(store)`：宿主分片存储的**体检入口**（`SMV-HOST-012` – `SMV-HOST-015`）。读一次索引，再把索引里生效的每一片各读一次，返回 `CommunityShardCheckResult`：
  `ok`、`reason`（`damaged` 有缺的或对不上的 / `store_error` 端口抛了 / `no_index` 没有可用的索引 / 完好为 `null`）、`shards`（索引里的片数）、`checked`（读到且对得上的片数）、
  `missing`（存储里没有的片，清单里的路径）、`mismatched`（读到了但与索引记的对不上的片，各带一处原因 `CommunityShardMismatch`：`works` 篇数 / `tags` 出现过的标签键 / `shape` 不是作品数组 / `key` 索引里的键与校验码对不上）、
  `unreadable`（读的时候端口抛了的片——没读成不等于缺）。只读不写，从不抛。
  为什么加：存储自己丢了一片以后，刷新照旧报 `unchanged`（远端改了别的片时报 `updated`），把缺片盖住——没变的分片刷新不去读。**刷新的行为这一版没有改**（无变化时仍是零写入）；发现丢片靠宿主定期调这个入口。
  恢复办法没变：删掉宿主自己存的索引，再刷新一次（全量重建）。接入指南第 9 节写了步骤与两点局限：重建期间读到的是「还没有」（`no_index`）；重建时远端已经换了版，旧版留下的分片键不再有人记得，会留在存储里。
  核不了的：校验码是对导出原文算的，存储里放的是解析后的作品，所以篇数与标签都没变的改动（例如只改了题名）体检看不出来；读取端同样不核内容。
- 主入口新增函数 `checkCommunityShards` 与类型 `CommunityShardCheckResult`、`CommunityShardMismatch`；没有删除或改签名。
- `alignStudyFramePool(pool, concepts, { limit?, minSharedTags?, maxShare?, minPoolForShare? })`：**整池对齐一次**（`SMV-FRAME-012`）。池里每个作品键各当一次种子，返回 `EvidenceFrameNeighborhood[]`；
  每一项与 `alignStudyFrames(那一篇, pool, concepts, 同样的参数)` 逐字相同（圈、排序、每圈上限与 `truncated`、逐组说明、地图、缺数字的队列、提示），项里的 `seed` 就是当种子的那一篇。
  返回的先后＝各作品键在池里第一次出现的先后；同一个作品键出现多次时先只留一份（留哪一份的规则与逐篇函数相同），留下的那一份当种子；空池回空数组。
  为什么加：导出时要给每一篇算邻居，逐篇调用每个种子都把「人人都有」的统计重做一遍，并且与池里每一篇逐组比。整池入口统计只做一次，
  再按概念及其上位、标签键、主题建倒排索引，每个种子只与可能进圈的作品逐组比（进圈的必要条件：某一组对到一样或同一个上位，或共享主题并共享够数的标签）。
  合成池上本机实测（`pnpm build && node scripts/bench-frame-pool.mjs --works 800`，脚本在仓里，可重跑）：400 篇 5.6 倍、800 篇 5.7 倍、1600 篇 7.3 倍，两边输出逐字相同——一次本机实测，不是容量承诺。
  另在一份约 2600 篇、真实形状的池上量过一次，约 6 倍（逐篇约 102 秒，整池约 16 秒）；那份数据与当时的脚本不在仓里，这个数无法从本仓复核。耗时仍随篇数的平方涨，只是系数小了。
  `alignStudyFrames` 的签名与结果都没变（内部把去重、统计、单个种子的对齐拆成了三段，两个入口共用）；契约类型没动。主入口新增函数 `alignStudyFramePool`，接口快照多一行。

### 行为变化
- 竞争值检查（`reconcileRows`）的结论不再随行的先后变（`SMV-ROW-008`、`SMV-ROW-009`）。以前有两处会随先后变，这一版都改了：
  1. 以前同一位置的每一行只与这一组里排在最前的那一行比；容差不传递，所以三条以上时结论取决于谁排第一。现在两两比：只要有一对超出容差，这一组全部标成有争议（`competing_value`）；两两都在容差以内才互为复录。
     例：同一位置三条 -0.420、-0.424、-0.416（容差绝对 0.005），以前 -0.420 排第一时三条都成立，另两条排第一时三条都有争议；现在六种顺序都是三条有争议。
  2. 一对算不算一致，以前只按一个方向比（相对容差按排在前面那一行的数算），差落在相对容差边上时换个先后结论会翻。现在一对要**拿哪一条当基准都在容差以内**才算一致——相对容差等于按两个数里绝对值较小的那个算。
     例：同一位置两条 20 与 20.1（相对容差 0.5%：20.1 的 0.5% 够，20 的 0.5% 差一点不够），以前 20 排在前面时两条互为复录、照常成立，20.1 排在前面时两条有争议；现在两种顺序都是有争议。
  对接入方的影响：同一位置有三条以上、以前碰巧算成一致的行，以及只有两条、差恰好落在相对容差边上（差在较大数的 0.5% 以内、较小数的 0.5% 以外，且超过绝对容差）的行，升级后会变成有争议、不再进图；重新导出一次即可，不需要改代码。两条行的差不在这条边上的，结果与以前相同。
  `matchReExtraction` 本身没改（复录比对仍按被复录的那一行算相对容差）；它的两个参数换个先后，差在边上时结果可以不同，这一点写进了它的注释。
  行为快照（`test/regression.test.ts`）没有变化。
- 研究框架对齐（`alignStudyFrames`、`alignStudyFramePool`）：「只共享人人都有的」（`common`）现在两边都找（`SMV-FRAME-014`）。以前只从种子一边找：同一个概念有两种写法、其中一种写法出现在太多作品上时，
  用常见写法的那一篇当种子，这一组算 `common`；用少见写法的那一篇当种子，同一组算 `unknown`，于是两篇互看可以落在不同的圈（一边相近、一边相关）。现在两边当种子都算 `common`，圈也相同。
  对接入方的影响：这种搭配下，少见写法那一篇的邻居里，对方的这一组从 `unknown` 变成 `common`，圈可能从相关升到相近（证据地图与提示随圈变）；其余搭配的结果不变。重新算一次邻居即可，不需要改代码。
  行为快照没有变化。

### 仓内

- `spec/`：对外承诺的行为写成中文场景（118 个，15 个域），每个场景由测试上的 `// @spec <编号>` 标记指着；对照表在 `spec/TRACE.md`。
- `scripts/check-spec.mjs`（规格追溯闸）进了 `pnpm check`：已实现的场景必须有在跑的测试引用，测试引用的场景必须存在。
- 改行为的顺序写进了 CONTRIBUTING：先写场景，再写带编号的失败测试，再实现。写法见 `spec/README.md`。
- 测试只加了注释标记与一个待办，是计划中、未实现的行为：`SMV-HOST-011`（合成表说不能汇总的社区数字，标签图也不画菱形）。
- 补了邻居关系对称的场景与性质测试：`SMV-FRAME-013`（同一个池、不截断时，甲的邻居里有乙，乙的邻居里就有甲，而且在同一圈）。增量重算靠这条性质，以前没有测试守着。
  评审用一个反例证明这条性质原先并不成立（同一概念两种写法、其中一种人人都有），已按上面「行为变化」修掉，反例进了测试（`SMV-FRAME-014`）。性质测试是固定的伪随机池加手工反例，不是证明；增量重算上线前仍应在真实池上逐对核一次。
- 补了八处现有行为的测试，实现没动；当初为了与测试对齐而收窄的场景放宽回原意：
  两个人抄的数字度量不同、或区间超出容差算不一致（`SMV-ROW-004`）；同一位置数值冲突的两条行都不进图（`SMV-ROW-007`）；
  重复的结果行挡住汇总并写明原因（`SMV-SYNTH-005`）；被拉黑账号的断言不计、也不从交进来的记录里删（`SMV-QUORUM-007`）；
  词条前紧挨着 not、no 不算命中（`SMV-TAGGER-002`）；密钥不出现在返回的数据里（`SMV-SOURCE-007`）；同一级里二对一仍然是争议（`SMV-LEDGER-002`）；
  边界闸有了「喂违规样本，闸失败」的测试（`SMV-API-007`）。每条都用故意改坏实现的办法确认过测试会红
  （`SMV-SOURCE-007` 新加的那条只看返回的数据：把密钥拼进外部作品的题名时它会红；地址与日志里没有密钥由原有的那条测试守着）。
- 新增 `scripts/bench-frame-pool.mjs`：整池对齐与逐篇对齐在合成池上的耗时对比，并核对两边输出逐字相同；不进 `pnpm check`。
- `scripts/check-boundary.sh` 与 `scripts/check-entry-graph.mjs` 可以带一个参数指定要查的仓根（不带参数照旧查本仓）；指的目录里没有 `src/` 时失败，不当成干净。
- 已知问题（行为没改，先记下）：边界闸是按源码文字查的，有四种写法拦不住——`globalThis.fetch(…)`、动态 `import('./service')`、`process['env']`、`XMLHttpRequest`。这一版没有改，评审时留意。
- 已知问题（行为没改，先记下）：宿主把 `community.apply` 设成 `tags_and_records` 时，标签图只查同度量、同方向、同设计、有方差、至少 5 项，不查同结局、编辑审核与独立性——不同结局的五行社区数字会被画成一个汇总菱形，而合成表对同一批数据不汇总。修之前，建议接入方把这个设置留在 `off` 或 `tags_only`，或把 `community.minVerification` 设成 `editor`。

## 0.6.14（2026-12-03）

契约没变，`EVIDENCE_CONTRACT_VERSION` 仍是 0.6.11。只改了内置中英词典的文字：读者看到的那部分改成大白话。键、占位符、判定与计算都没变；用 `mergeMessages` 自己覆盖过这些句子的接入方不受影响。

### 行为变化（文字）
- 图种名后面的说明（`view.*`）、为什么画不了更好的图（`downgrade.*`、`blocker.*`）、能不能合起来算（`pooling.*`）、部分图注（`caveat.*`）、百分比按多少篇算（`denominator.*`）、篇数够不够（`reliability.*`）、三圈的说明（`frameRing.*`）都改成了不用术语的说法，例：「森林图：逐项效应与置信区间」→「森林图：每项研究一行，画出它的结果和大概的范围」。
- 合起来那一句（`text.pooled`、`text.pooled_short`）先说「几项研究合起来」，再把置信区间、预测区间、I² 各用一句白话说清；术语留在括号里。敏感性分析（`text.sensitivity`）同理。
- GRADE 四档的含义（`certainty.meaning`）改成白话转述（仍按 Balshem et al. 2011 表 2 的意思）；降级、升级的理由（`certainty.down` / `certainty.up`）与那一句（`text.certainty`、`certainty_down`、`certainty_up`）改成「因为……，调低了 / 调高了」。
- 阶梯与分组的提示（`text.usable`、`ladder_*`、`frame_queue*`、`frame_map_*`、`frame_not_pooled`、`children_title`、`children_unavailable`、`unknown`、`multi_label_sum`）改成白话；中文的 `text.usable`、`ladder_current` 语序变了（先总数后可用数）。
- 阶梯缺什么时用的字段名（`ladderField`）与 `text.frame_blockers` 改成白话（「人数」「效果的数字」「范围」，「不能合起来算」）。
- 编辑与后台看的文字（入库问题、设置、账本、导出问题、质量指标）没改。
- 行为快照（`test/regression.test.ts`）只有上面这些文字变了。

### 公开接口
- 没有变化。

## 0.6.13（2026-11-29）

契约没变，`EVIDENCE_CONTRACT_VERSION` 仍是 0.6.11。三件事，都是行为变化：**研究对象连上位一起比**、**核心圈要求对上的干预是两边的主角**（`alignStudyFrames`）；**社区判了「没有」的概念，模型写成「vs X」也挡住**（`studyFrameFromCommunity`）。

### 行为变化
- 判断「两边各剩下对不上的值 ⇒ 研究对象不同（none）」时，每个值的上位也算作这一边的值。例：「儿童 + ADHD」对只写了「成人 ADHD」（上位是 ADHD 与成人）的一篇，以前 ADHD 对上了、剩下的「儿童」只在一边，算作同一个上位；现在「成人」与「儿童」两边都对不上 ⇒ none。
  「一样 / 同一个上位」本身仍按原来的值算：学龄前儿童对儿童还是上位，不因为展开了上位就升为一样；只写 ADHD（不限年龄）的一边对成人 ADHD 仍是上位。
  起因：读摘要的模型常只给「成人 ADHD」而不另给「成人」，独立评审复测时儿童研究与成人研究的核心配对从 0 涨到 147。
- 核心圈另要求对上的干预是两边的主角：一样的干预至少占每一边干预概念的一半。按概念数（同一概念的几个别名算一个）；同一边里是另一个值的上位的（与「哌甲酯」一起标的「兴奋剂」「药物治疗」）不计入；人人都有的干预不计入。原始研究不受这条限制（多臂试验里那一臂的数字照样能抽）；缺数字队列也不受（照旧按「做同一件事」）。列了一串干预的泛泛综述只因其中一样对上，进相近而不是核心。
  起因：独立评审抽 40 对核心邻居，6 个错配里有 3 个来自同一篇列了多种治疗的叙述综述。
- `studyFrameFromCommunity`：社区判了「没有」的概念，模型建议写成「vs X」时也不进对照组（以前只挡同名的建议）。

### 公开接口
- 没有变化。

## 0.6.12（2026-11-29）

契约没变，`EVIDENCE_CONTRACT_VERSION` 仍是 0.6.11。一个写法约定（行为变化很小，只影响 `studyFrameOf`）：

### 行为变化
- 标签写成「vs X」（不区分大小写，「vs.」也认）而 X 能解析到概念时，X 进**对照**组；X 是干预概念（如另一种药）时也进对照组，不进干预组。词表里本来就有「vs placebo」这种别名的照旧。
  用途：读摘要的模型用「vs Methylphenidate」表示哌甲酯在这篇里是对照，而不是被研究的干预——以前这类论文会因为提到哌甲酯而和哌甲酯试验进同一个核心圈。

### 公开接口
- 没有变化。

## 0.6.11（2026-11-29）

契约（`src/types.ts`）只做加法：`EVIDENCE_FRAME_MATCHES` 加成员 `common`，`EVIDENCE_CONTRACT_VERSION` 改为 0.6.11。一件事：**人人都有的概念不决定圈**（行为变化，只影响 `alignStudyFrames`）。

### 行为变化
- 池（含种子）至少 20 篇时，出现在超过 20% 作品上的概念（与「共享标签」同一个门槛）在干预、对照、结局里对齐时从两边拿掉再比；拿掉后有一边空了、而两边原本共享它的，这一组记为 `common`（只共享人人都有的）——不算对上的一组，也不算对不上。
- 研究对象照旧用完整的值比较（它是限定条件：年龄段再常见也要比，儿童对成人照旧是 none）；只有这一组的「一样 / 同一个上位」完全靠这样的概念撑起来时，才降为 `common`。
  第一版对研究对象也是先拿掉再比，独立评审复测发现儿童、青少年、成人在这个语料里都超过 20%，被一起拿掉，儿童研究与成人研究混进核心（抽 40 对核心邻居错 12 对），所以改成现在这样。
- 起因：在一个全部是 ADHD 论文的语料里，研究对象这一组总是「一样」，相近圈只要再对上一组就成立，太宽。在 2623 篇上：有相近邻居的作品 1639 → 872，相近邻居数的中位数 353 → 65；核心圈不变（260 篇、2834 个核心邻居）。
- 视图：`common` 写成「只共享人人都有的，不算（ADHD）」；词典的 `frameMatch` / `frameDesignMatch` 加 `common` 一句（中英）。

### 迁移
- 按 `EvidenceFrameMatch` 穷举取值的宿主代码要加上 `common`（只做加法的联合成员）。

### 公开接口
- 没有新增或删除的导出。

## 0.6.10（2026-11-29）

契约没变，`EVIDENCE_CONTRACT_VERSION` 仍是 0.6.6。两个写法，给读摘要的模型报研究设计用（行为变化很小，只影响 `studyFrameOf`）：

### 行为变化
- `FRAME_DESIGN_TAGS` 加「non-randomized / non-randomised controlled study」→ 非随机对照。
- `FRAME_PRIMARY_HINTS` 加「original research」：模型认出是原始研究、但不属于任何一种标准设计（遗传关联、方法验证、动物或实验室研究）时报它，只让 `primary` 为 true、不推设计。

### 公开接口
- 没有变化。

## 0.6.9（2026-11-29）

契约（`src/types.ts`）没变，`EVIDENCE_CONTRACT_VERSION` 仍是 0.6.6。一件事：**研究框架推断研究设计的线索变多**（行为变化，只影响 `studyFrameOf` / `studyFrameFromCommunity`）。

### 新增（代码）
- `FRAME_PRIMARY_HINTS`：只说明「这是一项原始研究」、说不出具体设计的写法（Longitudinal / Prospective / Retrospective / Follow-Up Studies、Registries、Surveys and Questionnaires 等）。
- `FRAME_DESIGN_TAGS` 加 MeSH 里只在一种设计上用的主题词：Cohort Studies、Case-Control Studies、Cross-Sectional Studies、Qualitative Research、Double-Blind Method、Single-Blind Method、Random Allocation。「Randomized Controlled Trials as Topic」是讲试验的论文，不在里面。

### 行为变化
- 设计的来源按顺序：社区裁决 → 明确的设计词（打标签器的建议、宿主给的关键词与 MeSH）→ 标题里明确写出的设计（non-randomized / quasi-experimental、randomized / double-blind / placebo- 或 sham-controlled、case-control、cross-sectional、mixed methods、qualitative / interview study / focus group、case report / case series、cohort）。综述不推原始研究设计。
- 还是没有设计时，`FRAME_PRIMARY_HINTS` 的词或标题里的 trial / register-based / registry / nationwide / population-based / longitudinal / prospective / follow-up study / survey 让 `primary` 为 true、设计仍为 null——「设计同档」规则因此能把它们与综述分开。
- 「Cohort Studies」单独出现、「Single-Blind Method」只算原始研究（前者索引得宽，后者不代表随机）；「Cohort Studies」与 Longitudinal / Prospective / Follow-Up Studies 同时出现才推成队列。标题有「cohort」但同时写着 baseline / prevalence 的不推队列（多半是对基线数据的横断面分析）。
- 在一个 2623 篇的真实语料上：设计「不知道」的从 1421 篇降到 991 篇，能判断是原始研究的从 291 篇升到 721 篇；核心邻居里设计未知的配对从 933 对降到 649 对。
  独立评审按随机种子 7 抽查：新推出的设计 40 个里 36 个对、2 个错、2 个说不准；新标为原始研究的 20 篇全对。两个错（基线横断面分析被标成队列、MeSH Cohort Studies 把病例对照影像研究标成队列）按上一条收紧后排除。
- 剩下的约 990 篇没有任何可用的线索（标题与 MeSH 都说不出设计），多为机制、遗传、影像研究与评论；要么人标，要么等能读摘要的打标签器。

### 公开接口
- 主入口新增 `FRAME_PRIMARY_HINTS`。

## 0.6.8（2026-11-29）

契约（`src/types.ts`）没变，`EVIDENCE_CONTRACT_VERSION` 仍是 0.6.6。一件事：**社区裁决不成立的标签压住模型建议**（行为变化，只影响 `studyFrameFromCommunity`）。

### 行为变化
- `studyFrameFromCommunity`：作品上社区裁决为不成立（absent）的标签，即使在 `suggestions` 里，也不进研究框架。人说了「不是」，就不再按模型的说法分组、对齐。为按组投票做准备：标注页让人对每组里的模型建议点「不认可」，裁决成立后它会从分组里消失。
- 社区成立的标签与模型建议同键时照旧算社区的；有争议（disputed）的标签不进框架，模型的同键建议照常保留。

### 公开接口
- 没有变化。

## 0.6.7（2026-11-29）

契约（`src/types.ts`）的形状没变，`EVIDENCE_CONTRACT_VERSION` 仍是 0.6.6（只改了 `EvidenceFrameNeighborhood.queue` 的说明文字）。一件事：**研究框架的核心圈要求设计同档**（行为变化，只影响 `alignStudyFrames`）。

### 行为变化
- 核心圈除了干预与结局都一样，还要求设计同档：一边是原始研究、一边是综述 / meta 分析的，进相近圈。设计「不知道」不算不同档，照样能进核心（语料里多数论文的设计没人标、也推不出来，把「不知道」也排除会砍掉七成以上的核心邻居）。
- 「缺数字的队列」改为按内容算：干预与结局都一样、还没有结果行的原始研究，不论它在核心还是相近圈。种子是综述时，它讲的那些试验在相近圈，但仍会出现在队列里——读者打开综述，正需要知道该去抽哪几篇的数字。
- `studyFrameOf`：标题明说是综述或 meta 分析的（systematic review、meta-analysis、umbrella / scoping / narrative review、「A review of …」），即使出版物形态没标综述，也算二次研究；病历 / 记录回顾（chart review、medical records review）不算。只判断「是不是原始研究」，不推具体设计。
- 在一个 2623 篇的真实语料上：核心邻居对从 1629 对降到 1484 对，其中跨档的 266 对全部移出；有核心邻居的作品 272 → 266；标题规则多认出 18 篇二次研究；队列 294 → 291 篇（3 篇模型推成原始研究、标题却说是 meta 分析的移出）。
  独立评审按同一方法抽 40 对核心邻居：错的从 6 对降到 4 对。剩下的主要缺口是设计「不知道」的论文（约 1400 篇，多为没标设计的原始研究），要靠人标设计。

### 公开接口
- 没有变化。

## 0.6.6（2026-11-29）

契约（`src/types.ts`）只做加法，`EVIDENCE_CONTRACT_VERSION` 改为 0.6.6。两件事：**词表打标签器不认被否定的命中**（行为变化）与**概念可以标成「只用来归类」**（契约加法）。

### 行为变化
- `createVocabularyTagger`：拉丁词条命中处紧挨着的前一个词是 non / not / no / without，或后一个词是 naive / naïve，这一处不算命中——「non-pharmacological treatment」不再打出「药物治疗」，「stimulant-naive」也不再打出药物标签。「with and without X」「with or without X」里的 without 不算否定；「free」不当否定（「gluten-free diet」「relapse-free survival」讲的正是这个主题），代价是「medication-free」仍会打出药物标签。同一段正文里还有一处没被否定的命中就照常算；更远的否定（「not treated with any medication」）不认。标点在匹配前折成空格，否定可能跨过句号或括号（少见）。中日韩词条不处理否定。
  在一个 2623 篇的真实语料上，70 篇的建议因此变了：65 篇不再被标「药物治疗」（非药物干预、认知行为治疗、体育锻炼、正念、神经反馈等）、4 篇不再被标「兴奋剂」、1 篇不再被标「随机对照试验」（原文是 non-randomized）；没有新打出的标签。
  按版本区分新旧结论的宿主，升级时把打标签器的 `version` 一起换。

### 新增（契约，只做加法）
- `EvidenceConcept.grouping?`：只用来归类的概念（如「产前暴露」）。研究框架对齐时，两边都写了它只算对到同一个上位、不算一样，与「词表里还有下位的概念」同样对待；研究对象这一组不受影响。`readCommunityExport` 读概念时保留这个字段。

### 公开接口
- 没有新增或删除的导出。

## 0.6.5（2026-11-28）

契约（`src/types.ts`）没变，`EVIDENCE_CONTRACT_VERSION` 仍是 0.6.4。一件事：**研究框架的对齐规则收紧**（行为变化，只影响 0.6.4 新加的 `alignStudyFrames`）。
起因：在一个 2623 篇的真实语料上，一篇讲多种药的综述有 479 篇「核心」邻居，连一篇体育锻炼研究也在里面。

### 行为变化
- **同一个泛概念只算「同一个上位」**：泛概念是词表里还有下位的概念（如「药物治疗」下有「兴奋剂」）。干预、对照、结局里两边都写了同一个泛概念，以前算一样，现在算对到上位——一篇锻炼研究顺带被打了「药物治疗」，不等于它和药物综述研究的是同一个干预。研究对象不用这条（同一个病症就是一样）。
- **核心圈要求干预与结局都一样**：以前只要求干预一样、已知的组都一样、至少两组已知；现在结局也必须已知且一样（同一个比较、量同一个结局，这才是森林图的前提）。干预一样而结局不知道的，进相近圈。
- 同一语料上的结果：有核心邻居的作品从 1054 篇降到 252 篇，核心圈篇数的中位数 13。
- `frameRing.core.help` 的文案随之改写。回归快照未变（它不覆盖研究框架）。

### 公开接口
- 没有变化。

## 0.6.4（2026-11-28）

契约（`src/types.ts`）只做加法，`EVIDENCE_CONTRACT_VERSION` 改为 0.6.4（主次版本仍是 0.6，读 0.6.x 导出的宿主不受影响）。一件事：**研究框架**——论文层、按角色分组的多级标签，用来圈出「做同一件事」的研究。设计与依据见 Wiki 的 `Study-frames`。

### 新增（契约，只做加法）
- `EVIDENCE_FRAME_SLOTS`（研究对象 / 干预 / 对照 / 结局 / 设计）与 `EvidenceFrameSlot`、`EvidenceFrameConceptSlot`；`EVIDENCE_FACET_SLOT`：概念分面 → 槽（时间点不进论文层）。
- `EVIDENCE_FRAME_RINGS`（核心 / 相近 / 相关）、`EVIDENCE_FRAME_MATCHES`（一样 / 同一个上位 / 不一样 / 有一边不知道）、`EVIDENCE_FRAME_CAVEATS`。
- `EvidenceFrameValue`、`EvidenceStudyFrame`、`EvidenceFrameTerm`、`EvidenceFrameSlotAlignment`、`EvidenceFrameNeighbor`、`EvidenceFrameNeighborhood`。
- 与结果行的「框」（`EvidenceFrame`）不同：研究框架不带数字，只决定哪些研究在做同一件事，永不参与数值合并。

### 新增（代码）
- `studyFrameOf(input, concepts, opts?)`：一篇论文的标签（社区成立的、模型建议的）经概念词表解析，按概念的分面分进各组；词表外的进「其他」。研究设计取社区裁决，其次从模型建议的设计词推出；出版物形态是综述时，模型推出的原始研究设计不用。`FRAME_DESIGN_TAGS` 是常见设计写法的对照表。
- `studyFrameFromCommunity(work, concepts, { suggestions? })`：社区导出的作品 → 研究框架，只用契约里的字段。
- `alignStudyFrames(seed, pool, concepts, { limit?, minSharedTags?, maxShare?, minPoolForShare? })`：逐组、沿上位关系（最多 3 级）对齐，给出三圈邻居与每组对到哪一级、种子与核心 / 相近圈里原始研究的「干预 × 结局」篇数（同一个概念的不同写法并成一行）、核心圈里还没有结果行的原始研究（下一步该抽数字的）。
  研究对象是限定条件：这一槽里只有同一个概念或上下位（ADHD / 成人 ADHD）算配上，同一上位下的兄弟（儿童 / 成人）不算，两边各剩下配不上的值就算不一样。
  池（含种子）至少 20 篇时，出现在超过 20% 作品上的主题与标签不算共享；更小的池不过滤。池里同一个作品键只算一次（留结果行多的）。纯函数，池的顺序不影响结果。
- `checkConceptHierarchy(concepts)`：概念词表能不能拿来对齐——重复 id、上位不存在、上位跨分面、环、超过 3 级、同一写法指向两个概念（不分分面：标签不带分面）（`CONCEPT_HIERARCHY_ISSUES`）。
- `presentFrameNeighborhood(nb, { locale })`：四组芯片（注明模型建议 / 社区确认）、设计、各圈列表与逐组说明（设计槽有自己的说法）、地图（行列按本页语言排序）、缺数字的队列、提示与「不合并任何数字」；词典中英各加 `frameSlot`、`frameRing`、`frameMatch`、`frameDesignMatch`、`frameCaveat` 五节与十几条文案。
- 功能登记表加 `study_frames`；接入指南加第 10 节（含「别的标注平台怎么接这个引擎」）。

### 公开接口
- 主入口新增上面列的常量、类型与函数；没有删除或改签名。`EvidenceMessageCatalog` 加的五节与 `EvidenceMessageTemplates` 加的文案键都是**可选**的：自己实现整份词典的宿主不必补，缺了回落到引擎自带的同语言文案。

### 行为变化
- 没有：已有函数的输出不变，回归快照未变。

## 0.6.3（2026-11-24）

契约（`src/types.ts`）没变，`EVIDENCE_CONTRACT_VERSION` 仍是 0.6.2。两件事：**宿主分片存储**（公开接口加法）与**词表打标签器的正文匹配**（行为变化）。

### 新增（代码）
- `CommunityShardStore`（类型）：宿主实现的分片存储端口，五个动作——读 / 写索引，读 / 写 / 删一个分片。键是不透明字符串，值可直接存成 JSON；`writeIndex` 与 `writeShard` 各自原子即可，不需要事务，也不需要「列出所有键」。
- `CommunityShardIndex`（类型，另有 `CommunityShardEntry`）：索引——导出根、取数时刻、清单、生效的分片（路径 → 存储键 / 哈希 / 作品数 / 这一片里出现过的标签键）、附带文件的哈希与值，以及两张待清理的键清单（`pending` 写到一半的、`retired` 上一版退下来的）。
- `refreshCommunityShards({ base, get, sha256, store, now? })`：增量刷新——清掉上次留下的待清理键 → 拉清单与附带文件 → 同路径同哈希的分片不下载 → 变了的逐片下载、核 sha256、逐行解析、验形、核作品数（同一次下载的分片之间有同一篇作品 ⇒ 失败）→ 全部验过之后才动存储：先把要写的键记进 `pending`，再逐片写到按内容寻址的新键 → 最后换索引，旧键记进 `retired`、下一次刷新开头才删。
  返回 `updated` / `unchanged` / `failed`，带原因（整份快照的那几种，再加 `store_error`）、出问题的文件、下载 / 复用 / 移除的分片数与清理数（`CommunityShardRefreshResult`）。**任何一步不成，索引里生效的分片清单不动**，读到的还是上一版完整数据；清理绝不删生效的键；从不抛。索引读回形状不可用时当没有来刷，它里面还认得出的分片键在下一次刷新被清掉。
- `readCommunityShards(store, { tags })`：按标签键只读含这些标签的分片；跨片重复的作品只留先读到的一条并记数；索引指着的分片读不到 ⇒ `missing_shard`，没有可用的索引 ⇒ `no_index`，端口抛了 ⇒ `store_error`。
- `mergeCommunityRecordsFromShards(store, input)`：与 `mergeCommunityRecords` 同一段代码、同样的参数与结果，数据从分片存储来；`community.apply` 关着或没有标签时不读存储；读不成（含存储读回的作品缺字段、参数形状不对）⇒ 社区为空、外部示例原样、`ok: false` 并带原因；从不抛。标签键只归一一次，与整份快照那条路用同一组键。
- `createMemoryShardStore()`：端口的内存参考实现（测试与示例用）。
- `scripts/bench-community-shards.mjs`：两条路在同一份合成导出上的实测脚本（不进 `pnpm check`）。

### 公开接口
- 主入口新增 `refreshCommunityShards`、`readCommunityShards`、`mergeCommunityRecordsFromShards`、`createMemoryShardStore` 四个函数与类型 `CommunityShardStore`、`CommunityShardIndex`、`CommunityShardEntry`、`CommunityShardRefreshOptions`、`CommunityShardRefreshResult`、`CommunityShardReadResult`、`CommunityShardReadFailure`；没有删除或改签名。

### 行为变化
- **`createVocabularyTagger` 的正文匹配变了**（修 bug）。以前它拿标签归一去归一正文：归一后超过 100 个字符的正文（长标题、几乎所有摘要）整个不参与匹配，原文超过 1000 个字符的也一样；`/` 不当分隔，词条里的标点也不折叠。
  现在正文与词条（标签与别名）过同一个「匹配用归一」：先 NFKC（全角标点折成半角），换行、制表符、句读、括号、引号与 `/` 当分隔，其余折叠规则与标签键相同；正文不设标签长度上限（只有 20 万字符的保护上限，超了在词边界截断）。
  结果：同一批文献会**多打出一些标签**——长标题里的命中、摘要里的命中（置信度 0.5）、斜杠写法（「attention-deficit/hyperactivity disorder」、「ADHD/ASD」）、带标点的词条（如 `St. John's wort`）。以前能命中的现在照旧命中；
  输出的 `tag`、各字段的置信度、`rationale` 的格式不变（带标点或斜杠的词条，`rationale` 里引的是折叠后的写法）。按版本区分新旧结论的宿主，升级时把打标签器的 `version` 一起换。
- `normalizeTag` 没变（标签键是契约）；回归快照未变。

### 不变
- 契约、整份快照的接口（`refreshCommunityExport` / `mergeCommunityRecords` / `CommunityExportSnapshot`）与它们的行为都没变；小站照旧能用，不必迁移。

### 文档
- 接入指南第 9 节加「作品多了以后：按分片存」（实测表、端口要求、示例、失败语义）；打标签文档写明词表打标签器的匹配规则。

## 0.6.2（2026-11-23）

只有加法：**打标签质量度量**——把一组标签建议与人标的标准答案对照，标得对不对能量出来。

### 新增（契约，加法）
- `EvidenceQualityScore`（tp / fp / fn 与精确率、召回率、F1）、`EvidenceTagQuality`（覆盖率、微平均、按标签平均的 F1、逐标签）、`EvidenceLabelAgreement`（单选项的一致率与 Cohen κ）。
- `EVIDENCE_CONTRACT_VERSION = '0.6.2'`。社区导出的读取只核对主次版本，0.6.0 / 0.6.1 产出的导出照常能读。

### 新增（代码）
- `src/quality.ts`（主入口导出）：`scoreTagSets(gold, predicted)`——单位是（作品, 标签键），两边都归一，只评标准答案覆盖到的作品；`scoreLabelAgreement(pairs)`——单选项（如研究设计）的一致率与 κ。
  分母为 0 的指标是 null，不是 0。数值与 scikit-learn 1.9.1 的 `precision_recall_fscore_support`、`f1_score`、`cohen_kappa_score` 对过。
- 展示：`presentTagQuality`、`presentLabelAgreement`（中英；算不出的写「—」；没有标准答案只说一句）。
- 功能登记：`tagging_quality`（`scoreTagSets` → `presentTagQuality`）。

### 公开接口
- 主入口新增 `scoreTagSets`、`scoreLabelAgreement`、`presentTagQuality`、`presentLabelAgreement` 与类型 `TagSetInput`、`TagQualityView`；没有删除或改签名。

### 行为变化
- 无；回归快照未变。

### 文档
- Wiki 新页「检测基本盘」（七个目标与退出证据）；打标签文档第 10 节「标得对不对」；架构文档功能表多一行。
- 新增 `SECURITY.md` 与依赖更新配置。

## 0.6.1（2026-11-03）

只有加法，契约（`src/types.ts`）没变，`EVIDENCE_CONTRACT_VERSION` 仍是 0.6.0：**宿主插件层**——不走服务层、自己装配图谱的宿主接社区导出时，只需调两个函数。

### 新增（代码）
- `refreshCommunityExport({ base, get, sha256, previous, now? })`：拉一次社区导出——清单、附带文件（`bindings` / `concepts` / `frames`，404 当没有）、分片（集合与哈希都没变就复用上一份的作品、不下载）、逐个核 sha256、逐行解析、`readCommunityExport` 读回；作品数必须同时等于清单各分片之和与 `counts.works`，附带文件必须是数组。返回 `updated` / `unchanged` / `failed`；**失败时原样交回上一份**，带原因（`unreachable` / `bad_path` / `hash_mismatch` / `bad_json` / `bad_export` / `incomplete` / `host_error`）与出问题的文件。从不抛（宿主的 `sha256` / `now` 抛了也记为 `host_error`）；从存储读回的残缺快照不复用、整份重拉。引擎不出网：取文件的 `get` 与 `sha256` 都由宿主传入；清单里的路径只接受相对路径。
- `mergeCommunityRecords(snapshot, { tags, external, settings })`：`community.apply` 为 `tags_and_records` 时，把站内标签（任何写法，函数内换成 `normalizeTag` 键）对应的社区作品变成记录（一篇一条），并从外部示例里去掉同一篇（同 DOI 或同 OpenAlex 编号）；按导出里的标签键取，标签显示名与键不同也取得到。否则社区为空、外部示例原样。纯函数。
- 类型：`CommunityExportSnapshot`（可直接存成 JSON）、`CommunityRefreshOptions`、`CommunityRefreshResult`、`CommunityRefreshFailure`、`CommunityMergeInput`。

### 公开接口
- 主入口新增 `refreshCommunityExport`、`mergeCommunityRecords` 两个函数与上述类型；没有删除或改签名。

### 行为变化
- 无。服务层 `tags_and_records` 改用与 `mergeCommunityRecords` 同一份「社区作品 → 记录」与去重规则（内部模块，不导出）；回归快照未变。

### 文档
- 接入指南第 9 节加「自己装配图谱的宿主：两个函数」；Wiki 社区标注平台页「宿主插件层」。

## 0.6.0（2026-10-31）

只有加法，没有破坏性改动：**社区标注**——任何人都可以给公开论文打标签、说它是什么研究、从原文抄一行数字，别人可以认可 / 不认可 / 复录；
引擎提供契约、裁决规则、导出读取与宿主端口，平台（GitHub 仓库当数据库）与页面在独立的标注平台仓里。设计见 `docs/wiki/Tagging-model.md` 与 `docs/wiki/Community-annotation.md`。
升级步骤见接入指南第 8 节「从 0.5 到 0.6」。

### 新增（契约，加法）
- `EvidenceSourceId` 多一个成员 `community`；`EvidenceRecord.data_provenance?`（`EvidenceDataProvenance`：谁抄的、几人复核、从哪抄）。
- 作品引用与名片：`EVIDENCE_WORK_REF_KINDS` / `EvidenceWorkRef`（doi · openalex · pmid · url · title）、`EvidenceWorkCard`（书目、期刊、出版物形态、外部源的主题 / 关键词 / MeSH、摘要、撤稿）。
- 分面与概念：`EVIDENCE_FACET_IDS` / `EvidenceFacetId`、`EvidenceConcept`（受控概念：别名、`broader`、可核对的外部 id、结局的缺省类型与方向）。
- 比例裁决：`EvidenceQuorumRule`、`EvidenceQuorum`、`EvidenceWorkTag.quorum?`。
- 社区断言与裁决：`EVIDENCE_COMMUNITY_STATES`、`EVIDENCE_VERIFICATIONS`、`EVIDENCE_ANNOTATION_KINDS`、`EVIDENCE_ANNOTATION_OPS`、`EvidenceRowContextInput`、`EvidenceRowEffectInput`、
  `EvidenceAnnotationPayload`、`EvidenceAnnotation`、`EvidenceCommunityPolicy`、`EVIDENCE_COMMUNITY_ISSUES`、`EvidenceCommunityDecision`。
- frame 与阶梯差距：`EvidenceFrame`、`EvidenceFrameChange`、`EvidenceLadderGap`。
- 社区导出：`EvidenceCommunityExportManifest`、`EvidenceCommunityRow`、`EvidenceCommunityWork`、`EvidenceCommunityExport`、`EVIDENCE_COMMUNITY_EXPORT_ISSUES`。
- 图注 `community_annotated` · `single_extraction` · `community_pending_excluded`；设置 `community.apply`（off · tags_only · tags_and_records，缺省 off）、
  `community.minVerification`（缺省 double）、`community.tagStates`（缺省 present_only）与设置组 `community`。
- `EVIDENCE_CONTRACT_VERSION = '0.6.0'`。

### 新增（代码）
- `src/workref.ts`：`parseWorkRef`（DOI、doi.org 与出版社链接里的 DOI、OpenAlex 编号 / 链接、PubMed 编号 / 链接、其他链接、标题）、`workKeyOf`、`workRefOfKey`（与 `normalizeWorkId` 同一套作品键）。
- `src/stats.ts`：`normalQuantile`（标准正态分位数，Acklam 逼近，与 scipy 逐个对过）；`wilsonInterval` 签名不变。
- `src/ledger.ts`：`LedgerPolicy.quorum?`、`DEFAULT_QUORUM_RULE`、`assessQuorum`（Wilson 区间整体高于 / 低于门槛；`min_independent`；反对不足 `min_disputers` 只算挑战）、
  `resolveWorkTagsWithPending`；`resolveWorkTags` 在设了 `quorum` 时对那一层按比例裁决，pending 不出现在结论里。**不设时行为逐字不变**。
- `src/community.ts`（新，主入口导出）：`resolveAnnotations`（全部断言种类；分面单选；结果行整行原子、盲复录 `matchReExtraction`、peeked 不计独立复录、冲突自动争议、缺出处封顶 pending）、
  `reconcileRows`（竞争值）、`resolveConcepts`、`publicWorkCard`、`readCommunityExport`（契约主次版本核对、摘要置空并报、坏条目逐条报不抛）、`createCommunityPorts`（文章 / 账本 / 绑定端口与结果行、记录）、
  `mergeWorkTagSources`（先到先得）、`communityStateToWorkTagState`、`DEFAULT_COMMUNITY_POLICY`。
- `src/synthesis.ts`：`SynthesisContext.concept_ids?` / `timepoint_raw?`；`synthesisFrameKey`（抽出既有分面键；有概念 id 的分面用 id）、`summarizeFrames`、`previewFrameChange`。
- `src/ladder.ts`：`describeLadderGap`（到下一级差几条带什么字段的记录；汇总还差几项）。
- `src/onsite.ts`：`OnsiteIntakeOptions.source`（`onsite` / `community`：id 前缀与 `source` 随之）。
- `src/service.ts`：`EvidenceServiceOptions.community`（社区导出装成的文章端口）；设置 `community.apply` 为 `tags_and_records` 时社区记录并进标签级与主题级图谱，与外部示例同一篇（DOI 或编号相同）时留社区记录；端口抛错 ⇒ unavailable；计数层与共现图不收。
- `scholar-meta/openalex`：`createOpenAlexClient().fetchWorkCard(ref)`（单篇作品名片，三态：found / not_found / error，404 不是失败）、`autocompleteWorks(q)`（免费路径）；`workCardOf` 顶层导出；`WorkCardResolution`、`OpenAlexWorkHit` 类型。
- 展示：`presentWorkCard`、`presentCommunityDecision`、`presentCommunityWork`、`presentLadderGap`、`presentFrames`、`presentFrameChange`；`presentWorkTags` 每行多 `quorum_text`（按比例裁决的层才有）。
- 词典：`communityState`、`verification`、`facet`、`annotationKind`、`communityIssue`、`exportIssue`、`ladderField` 七节与一组 `text` 模板（名片、比例、复录、阶梯差距、frame），三条图注与三个设置项的文案（中英）。
- 功能登记：`community_records`（`service.getTagMap` → `presentEvidenceMap`）、`work_card`（`workCardOf` → `presentWorkCard`）、`ladder_gap`（`describeLadderGap` → `presentLadderGap`）、
  `frame_preview`（`previewFrameChange` → `presentFrameChange`）、`community_export`（`readCommunityExport` → `presentCommunityWork`）。

### 公开接口
- 主入口新增导出：`parseWorkRef`、`workKeyOf`、`workRefOfKey`、`normalQuantile`、`assessQuorum`、`DEFAULT_QUORUM_RULE`、`resolveWorkTagsWithPending`、`resolveAnnotations`、`reconcileRows`、`matchReExtraction`、`resolveConcepts`、
  `publicWorkCard`、`readCommunityExport`、`createCommunityPorts`、`mergeWorkTagSources`、`communityStateToWorkTagState`、`DEFAULT_COMMUNITY_POLICY`、`COMMUNITY_EXPORT_MAX_WORKS`、`synthesisFrameKey`、`summarizeFrames`、`previewFrameChange`、
  `describeLadderGap`、`presentWorkCard`、`presentCommunityDecision`、`presentCommunityWork`、`presentLadderGap`、`presentFrames`、`presentFrameChange`，以及上面列的契约常量。
  `scholar-meta/openalex` 新增导出 `workCardOf`。没有删除。

### 行为变化
- `presentWorkTags` 的每一行多了 `quorum_text`（不按比例裁决时为 null）；其余输出不变。
- 回归快照新增一组「社区标注」用例（裁决、导出读回、记录、阶梯差距、frame 变化与中英文案）；既有用例的快照没有变化。
- 缺省设置下（`community.apply: off`、不设 `quorum`、不配 `community` 端口）服务层与账本的输出与 0.5.0 相同。

### 文档
- 新 Wiki 页：`Tagging-model`（三层标签模型、上级标签的决定、一条标注怎样变成一张图）、`Community-annotation`（平台设计、裁决参数与算例、工作流、许可与隐私、三方边界）；路由 `community-annotation`。
- 接入指南：第 8 节「从 0.5 到 0.6」与第 9 节「接社区标注导出」；打标签文档第 9 节「公开社区的比例裁决」；架构文档功能表多五行。

### 多结局证据表
- 主入口新增 `intakeOutcomeRows`、`buildSynthesisTable` 及 `SynthesisContext` / `SynthesisTable` 类型：结构化多结局拆行、语义分面、报告/研究/结果分计数与独立性闸；复合指标保留组成不自动运算，不生成总体分数。
- 新增编辑侧 synthesis_table 功能与合成数据交互演示。没有新增 HTTP 路由，没有修改 src/types.ts 或旧 poolEvidence 的行为；完整数据/语义约束见 Wiki Outcome-synthesis。

### 公开接口与兼容行为
- `scholar-meta/client` 新增 `createEvidenceResultClient`，五个读方法返回判别结果，保留错误类别、HTTP 状态与 Retry-After 秒数；新增类型 `EvidenceClientError`、`EvidenceClientResult`、`EvidenceResultClient`。没有移除导出。
- 原 `createEvidenceClient` 仍返回 data/null，复用同一请求和验形实现，非成功状态保持不读取错误正文；不自动重试。无法编码的孤立 Unicode 代理项由此前的 URIError 拒绝改为失败结果（旧调用 null）。未改服务/HTTP 正文或 src/types.ts 契约。
- 未知或与 HTTP 状态不匹配的错误正文只报告 http_error，不透传服务器原始文本。新增 SDK 只是已有图谱/计数功能的诊断消费路径，不增加数据载荷或功能注册 ID。

### 外部请求行为
- 普通节点列表使用受支持的 per_page=100；group_by 保留200并跟随cursor（最多20页），重复/失败/计数漂移与无完整证据的满页拒绝返回全量结果。分组接受字符串/布尔/数值key并统一为字符串，数值未知哨兵-111归为unknown。
- live 新增六次无重试合约探针与脱敏工件；完整冒烟串行限速、最多80次实际请求，费用按响应记录。

- OpenAlex 每个响应先记录有效计费头，包括非成功状态和坏正文；每次重试前重新检查实例内 UTC 日预算。
- 429 的剩余额度明确为零时停止；支持 Retry-After 秒数/HTTP 日期。等待超过 4 秒时返回 null 交由宿主安排，不再截短服务端等待要求。仍最多重试两次，无全局预算保证。

### 开发检查
- 安装包检查通过当前 package-script 的 pnpm CLI 启动子进程，修复 Windows 的 spawnSync pnpm ENOENT；保留真实打包/安装与类型验收。


### 文档
- README（中英）：「它做什么」与「证据阶梯」两节合成「它怎么工作」，按四步讲清楚：
  - 数据从哪来：站内文章、外部文献库、编辑的决定、打标签模型各带什么；演示页三块各用什么数据、经过哪段引擎代码；
  - 怎么打标签：归一、别名组、配外部主题、审阅门槛；
  - 怎么出数据：验形、问外部源、连边、计数、算比例；
  - 怎么出图：证据阶梯按字段判，图种菜单按形状判，最后由视图模型出文字。

### 演示
- 页首加「这一页的数据从哪来、怎么变成图」：四步、这一页三块各用什么数据，以及「试一个标签」。后者用引擎的 `normalizeTag` / `groupTags` 现场归一、数篇数、看编辑有没有配主题，可以直接在下钻里打开这个标签。
- 下钻一节说明为什么主题下面是这几个标签（编辑配的）；证据阶梯与图种菜单的引言写明判图看的是什么（阶梯看字段，菜单看形状）。
- 上述演示修改不改变引擎契约；本节新增 SDK 诊断接口的变化另见“公开接口与兼容行为”。

## 0.5.0（2026-10-03）

只有加法，没有破坏性改动：引用**为什么**引（只转述申报的用途、写明是谁标的），以及给普通读者的「一篇文章在这批里的位置」。
升级步骤见接入指南第 8 节「从 0.4 到 0.5」。

### 新增（契约，加法）
- `EvidenceEdge.purpose?: EvidenceCitationPurpose`（`{ functions, declared_by }`）：只有 `cites` 边、且有人申报过才有；没有 ⇒ 不知道为什么引，不要猜。
- `EVIDENCE_CITATION_FUNCTIONS`（background · uses_method · uses_data · extends · replicates · confirms · disputes · reviews，取自 CiTO 最常用的几项）与 `EvidenceCitationFunction`；
  `EVIDENCE_CITATION_DECLARERS`（author · editor · machine）与 `EvidenceCitationDeclarer`。
- 入库问题 `unknown_citation_function`：只清掉认不出的用途（或认不出标注人的那条参考文献的用途），参考文献照收。
- `EVIDENCE_CONTRACT_VERSION = '0.5.0'`。

### 新增（代码）
- 入库：`OnsiteArticle.references` 的对象形式可以带 `functions`（我们的名字或对应的 CiTO 名称，带不带 `cito:` 前缀、完整 IRI 都认）与 `declared_by`（缺省 author）；
  `IntakeResult.purposes`（DOI → 用途）、`intakeArticles(...).purposes`（记录 id → DOI → 用途）。同一条参考文献写了两次、同一个人标的用途合起来。
- `buildRecordEdges(records, references, { purposes })`：连上的引用边带上申报的用途（拷贝）；外部源给的引用不带。服务层的标签图谱与主题图谱把站内文章申报的用途一路带到边上。
- 展示：`presentCitations(map)`——每条引用一句「《A》引用《B》：用了它的方法或工具（作者标注）」、这批里用到的用途的图例（短名、几条、推进了什么的白话）、没说明的与机器判读的各几条；
  `presentArticleContext(map, recordId)`——一篇文章的卡片：它是什么研究、这种研究能回答什么（站内申报的研究设计优先，其次出版物形态），它引用了谁、谁引用了它（写明用途的在前）、
  一句「这里引用它的 n 篇里：…」、用到的用途的白话、注意事项（没说明的几条、机器判读的几条、一篇兼有几种用途、只看这一批、被引次数衡量的是关注度）；被引次数只在这批外部作品里排名。
  线上来的用途在展示端再验一遍形，认不出的当作没申报。
- `presentWorks` 每行多 `kind_label` / `kind_text` / `kind_hint`。
- 词典：`citation`（`label` / `phrase` / `meaning` / `declarer`）、`studyDesignMeaning`（十二种研究设计各能回答什么、不能回答什么）、`publicationTypeMeaning`（常见出版物形态的白话）三节，
  以及引用与文章位置的模板（中英）。
- 功能登记：`citation_purpose`（`buildRecordEdges` → `presentCitations`）、`article_context`（`service.getTagMap` → `presentArticleContext`）。

### 公开接口
- 主入口新增导出：`EVIDENCE_CITATION_FUNCTIONS`、`EVIDENCE_CITATION_DECLARERS`、`presentCitations`、`presentArticleContext`。没有删除。

### 行为变化
- `presentWorks` 的每一行多了 `kind_label` / `kind_text` / `kind_hint` 三个字段（外部作品按出版物形态，比如「文献类型：论文」与一句白话）；其余输出不变。
- 站内文章在参考文献里申报了用途时，`getTagMap` / `getNodeMap` 下发的引用边多一个 `purpose` 字段；没申报时边的形状与 0.4.0 相同。
- 行为快照多一组：申报的用途随边下发、没申报的明说、设计与形态的白话（`test/regression.test.ts`）。

### 演示
- 下钻一节：每篇文章可以展开「它是什么研究、和这里的文章怎么联系」；作品清单下面是这批引用的用途图例（几条、没说明的几条、各推进了什么）。
  用途只靠文字区分、没说明的用虚线框，不靠颜色。演示数据里的站内文章申报了研究设计和参考文献的用途（作者、编辑、机器三种都有），多了一篇综述与一篇预印本。

### 文档
- 接入指南：第 1 节参考文献一行、第 4 节「引用为什么引、一篇文章的位置」、第 8 节「从 0.4 到 0.5」；架构文档功能表多两行。
- README「额度、隐私与已知限制」：子领域 / 领域 / 大类实体、按 DOI 批量查、往里一层与作品细节都已由 `live` 工作流对真实 API 核过（2026-10-02 全部通过），去掉「尚未实测」；写明期刊只在示例里数。

## 0.4.0（2026-10-02）

只有加法，没有破坏性改动：逐级下钻（往里一层、作品的期刊 / 免费链接 / 别的主题 / 同批引用）与审阅门槛。升级步骤见接入指南第 8 节「从 0.3 到 0.4」。

### 新增（契约，加法）
- 往里一层：`EvidenceMapData.children?: EvidenceTopic[] | null`（`null` ＝ 这次没取到，`[]` ＝ 往里没有）与 `children_partial?`；主题往里是编辑绑到它的站内标签（`level: 'tag'`，篇数＝站内文章数）。
- 作品细节：`EvidenceRecord.venue?`（`EvidenceVenue { id, name, type, is_oa, issn_l, publisher }`）、`oa_url?`、`topics?`（`EvidenceTopicRef[]`）、`cites?`（同一批里引用了谁）。
- 审阅门槛：`EvidenceRecord.reviewed_at?`、`EvidenceMapData.onsite_pending?`、`EvidenceOnsiteCounts.pending?`、`EvidenceTagGraph.pending?`；设置 `onsite.reviewGate`（`off` / `reviewed_only`，缺省 `off`）；入库问题 `awaiting_review`（只做标记）。
- 图注 `primary_location_only`（期刊按主要发表位置算）。
- `EVIDENCE_CONTRACT_VERSION = '0.4.0'`。

### 新增（代码）
- OpenAlex 适配器：`fetchNodeChildren(level, id)`（大类 → 领域 → 子领域 → 主题，按父过滤的列表，1 credit；第一页没拿到 ⇒ `null`，后面的页没拿到 ⇒ `partial`），外部源接口多一个可选方法 `children`；
  示例作品多取 `primary_location`、`topics`、`referenced_works` 三列（仍是 1 credit）：带上期刊、开放获取地址（只收 http(s)）、最多 5 个自己的主题，引用只留同一批里的。
- 服务：`getNodeMap` 带上往里一层（上级三级问外部源、缓存同缩放包、没取全的不进长缓存；主题级列出编辑绑定的站内标签与篇数）；
  `buildRecordEdges` 把外部作品自带的引用也连成引用边；审阅门槛开着时，标签图谱、主题图谱、站内层、共现图、编辑待办、绑定候选都只算审阅过的站内文章，并数出在等的篇数，`intake` 对没审阅的文章多回一条 `awaiting_review`。
- `applyReviewGate(records)`、`isReviewed(record)`：不用服务门面的接入方自己过门槛。
- 展示：`presentNodeChildren`（相对长度，不给占比）、`presentWorks`（期刊、能不能免费读、别的主题与标签、同批引用、被引数）、`presentRecordFacets`（这批作品还挂着的主题、站内标签、期刊——只在这批里数）；
  `presentEvidenceMap` 多 `children`，有在等审阅的文章时 `notices` 里说一句；`presentOnsiteCounts` 多 `pending_text`；`presentTagGraph` 的图注里说在等的篇数。
- 词典：`venueType` 一节、下钻与 `onsite_pending` 的模板（中英）。

### 行为变化
- `presentEvidenceMap` 的视图模型多一个 `children` 字段（没下发时为 `null`）。
- 几句英文的计数改成「名词: 数字」的写法，不再出现「1 articles」：`onsite_count`（`On-site articles: 3`）、`queue_articles`、`undeclared_design`、`unknown`、`sample`、`scope_other`、`graph_threshold`、`graph_collapsed`。中文不变。
- 服务层示例作品的缓存键换了（`sample2`），升级后每个节点第一次请求会重新取一次示例（1 credit）；共现图的缓存键带上审阅门槛，切换门槛立即生效。
- 行为快照：标签研究图谱那一例多了 `children: null`；新增一例「下钻」（子领域往里一层、主题往里的站内标签、作品清单、还挂着什么、同批引用）。

### 闸与测试
- `test/openalex.live.test.ts` 加往里一层与作品细节的实测；新工作流 `.github/workflows/live.yml`：手动触发，或推送改了适配器时对真实 API 跑一遍（有仓库 secret `OPENALEX_API_KEY` 就带上）。
- 服务、适配器、展示、入库、演示各加下钻与审阅门槛的用例。

### 文档
- 接入指南：第 1 节加「只让审阅过的文章进标签系统」，第 4 节加「下钻：从大类一路点到文章」，第 8 节加「从 0.3 到 0.4」；README 的诚实规则加一行、入口表与演示一节跟着改；架构文档的功能表加四行。
- 「这个节点的论文都发在哪些期刊」的全量分布暂不提供：外部源的分组只回前 200 个来源，按引擎的分母规则会算错，等有了「截断的格子」这种形状再加。

### 演示
- 新区块「下钻」：一棵虚构的分类树，从大类一路点到文章；文章的期刊、能不能免费读、还挂着的主题与标签、互相引用（指针停在一篇上会标出有引用关系的），以及审阅门槛的开关。跑的是引擎真正的服务层，外部源换成内存里的树，页面仍不连网。

## 0.3.0（2026-10-02）

**破坏性一处**：`EvidenceEffect.value` 可以是 `null`（见下，迁移只需改读它的地方）。其余是加法与修正。升级步骤见接入指南第 8 节。

### 破坏性（BREAKING）
- `EvidenceEffect.value` 由 `number` 改为 `number | null`：`null` ＝ 没有点估计（只申报了精确 p 与样本量——这样的研究能进信天翁那一级）。
  此前这种情况只能写 `NaN`，而 `NaN` 经过 JSON 就成了 `null`，类型对不上。
  **迁移**：读 `effect.value` 的地方改用 `pointEstimate(effect)`（有限的数才返回，否则 `null`）；TypeScript 会把要改的地方都标出来。引擎仍把 `NaN` 当作「没有」。

### 新增（契约，加法）
- 偏倚风险：`EvidenceRecord.risk_of_bias?`（`EvidenceRiskOfBias { tool, overall, source }`）；`EVIDENCE_ROB_TOOLS`（`rob2` / `robins_i` / `other`）、`EVIDENCE_ROB_JUDGEMENTS`、`EVIDENCE_ROB_SCALES`（每种工具认哪几档）。
- 敏感性分析：`EvidencePooling.sensitivity?`（`EvidencePoolingSensitivity`）。
- 证据确定性（GRADE）：`EvidenceMapData.certainty?`（`EvidenceCertainty { level, outcome, source, url?, rated_down_for?, rated_up_for? }`）；`EVIDENCE_CERTAINTY_LEVELS` / `EVIDENCE_CERTAINTY_DOWNGRADES` / `EVIDENCE_CERTAINTY_UPGRADES`。
- 入库问题：`ci_without_estimate`、`unknown_rob_tool`、`rob_judgement_invalid`、`rob_source_missing`。
- `EVIDENCE_CONTRACT_VERSION = '0.3.0'`。

### 新增（代码）
- `appraisal.ts`：`checkRiskOfBias` / `isValidRiskOfBias` / `robBand` / `isHighRiskOfBias` / `summarizeRiskOfBias`，`checkCertainty` / `checkCertainties`，`EVIDENCE_ROB_BANDS`、`APPRAISAL_TEXT_MAX`。
  引擎**不评**偏倚风险与证据确定性：只验形、如实转述（必须写明是谁评的），并只按成文的规则用。
- `poolEvidence`：参与汇总的研究里有偏倚风险高的（RoB 2「高」、ROBINS-I「严重」「极严重」、其他工具「高」）⇒ 另给去掉它们之后的判定与估计（Cochrane Handbook v6.5 §10.14）；主分析不变；没评过的不去掉。
- `intakeArticle` 收 `risk_of_bias`（写法宽松：`RoB 2`、`Some concerns`……；工具认不出、档位对不上、没写谁评的都整条不收并报问题）。
- 服务：可选端口 `CertaintySource`（内存实现 `createMemoryCertaintySource`）：标签级与节点级图谱带上这个范围的评级，逐条验形；取不到 ⇒ `certainty: null`；不接 ⇒ 不下发。
- 展示：`presentRiskOfBias`、`presentRiskOfBiasSummary`、`presentCertainty`（GRADE 符号 ⊕⊕◯◯ 与各档标准含义，Balshem et al. 2011）；`presentView` 多一句 `sensitivity_text`；
  `presentEvidenceMap` 多 `risk_of_bias`、`certainty`，没取到评级时 `notices` 里说一句。
- `pointEstimate(effect)`、`effectDecimals(metric, ciLow, ciHigh)`、`pickMachineCandidate`、`MACHINE_CANDIDATE_LIMIT`。
- 词典：`rob`、`certainty` 两节与相关模板（中英）。

### 修正（行为变化）
- **只有精确 p 与样本量的站内文章不再被入库丢掉**：点估计可以不填；填了但不合法只清点估计，p 与样本量照收；没有点估计的区间清掉（`ci_without_estimate`）。站内数据从此能到信天翁那一级。
- **标签配主题带上把握**：`resolveTopicForTag` 一次看最多 10 条候选（自动补全 0 credit），候选里有同名主题就取同名的（以前只取第一条），配上时带 `confidence: 'exact' | 'first_hit'`——
  短词、缩写的第一条常常只是字面上沾边，`first_hit` 必须如实标出来。服务层的机器绑定用同一个挑法；它的缓存键换了，升级后第一次请求会重新问一次。
- **汇总那句话的数字**：点估计与各区间同一个小数位（按 95% 置信区间的宽度定；比值、标准化效应量、相关系数、患病率至少 2 位；最多 4 位），负号用 U+2212（`−`）。

### 闸与测试
- 行为回归快照 `test/regression.test.ts`：阶梯与汇总、图种菜单的形状网格、入库验形、标签归一与绑定、站内层、共现图、统计、服务端到端；快照变了要在 CHANGELOG 写明行为变了什么。
- 安装包闸 `pnpm check:package`（并入 `pnpm check`）：按发版的方式打出 `.tgz`，在空目录里装上，CommonJS / ESM 各加载一遍五个入口，
  TypeScript 用 bundler 与 node16 两种解析编译接入方代码（连同包里的 `.d.ts`），再走一遍客户端 → 读口 → 服务。
- `test/appraisal.test.ts`；演示数据的效应量（含只有 p 与样本量的）与偏倚风险都过入库验形、入库前后同判。

### 文档
- 接入指南：加「偏倚风险与证据确定性」一节、「升级：从 0.2 到 0.3」；README 的诚实规则加一行；`docs/tags.md` 写明机器候选的挑法。
- 贡献规则：行为快照与安装包闸；提交信息与 PR 文字里不写会话链接。

### 演示
- 汇总场景改为 6 项随机试验，每项带虚构的偏倚风险评定：森林图右侧多一栏（颜色之外还有符号，没评过画空心圈）、敏感性分析、偏倚风险概况、一条虚构的证据确定性评级；
  设计混杂的场景里，队列研究的偏倚风险改用 ROBINS-I。

## 0.2.1（2026-10-02）

只做加法：接入方照常同步即可（契约多一个可选字段，见下）。

### 新增（契约，只做加法）
- `EvidenceCountSeries.sample_gate?`（`EvidenceSampleGate { min, n, ok }`）：接入方样本门的回显——这一维有值的篇数与门槛。

### 新增（代码）
- 站内层可以只要部分维度、带接入方自己的样本门：`countOnsiteLayer(records, { …, dimensions?, sampleGates? })`。
  `dimensions` 只下发这几维的格子（缺省＝全部；`availability` 仍覆盖全部站内维度，契约形状不变）；
  `sampleGates[d]` ⇒ 这一维有值的篇数不到 N 时按 `sampleOk: false` 判图（除主题图与清单外先不画）并回显 `sample_gate`。
  引擎的比例门槛（`MIN_ONSITE_FOR_SHARE_CHARTS`）照常叠加，不做成设置。新导出 `onsiteValueCount`（样本门数的「有值篇数」）。
- `presentSeries` 原样转交 `sample_gate`；`presentOnsiteCounts` 只给下发了格子的维度出图种菜单；验形认得 `sample_gate`。

### 闸与测试
- 契约常量表证明「齐」：`test/contract-tables.test.ts` 在编译期核对每张「先有联合、后有表」的常量表覆盖联合的全部成员
  （漏了 `pnpm typecheck` 当场报出缺的值），阶梯表对照全部视图种类，全部常量表无重复值。
- 私有词闸的自测与调用者隔离：子进程不再继承调用者的 `GIT_*`（比如 git 钩子里的 `GIT_DIR` 会让自测的提交落进调用者的仓）、
  `PRIVATE_TERMS_*` 与全局 / 系统 git 配置；加了两条回归测试。
- 私有词闸加隐去模式（`PRIVATE_TERMS_REDACT=1`：只印类别与处数，不印命中的内容、文件名、引用名）；
  CI 从仓库 secret `PRIVATE_TERMS` 读词表并用隐去模式跑——公开的日志里不出现私有词。没设 secret 时照旧跳过。

### 文档
- README 加在线演示链接；接入指南「安装」改为 release 安装包为首选，补「只用站内层」的用法与「账本里的账号 id 用假名」。

### 发版与安装
- `release` 工作流（`.github/workflows/release.yml`，逻辑在 `scripts/release.sh`）：`main` 上 CI 跑绿后，`package.json` 的版本还没有 tag
  就在那个提交上打 tag、建 GitHub release（说明由 `scripts/release-notes.mjs` 从 CHANGELOG 取这一版的一节），附上编译好的安装包 `scholar-meta-x.y.z.tgz`；
  已经发过的版本只补缺的 release 或安装包，重复运行无害。仓库设了 `NPM_TOKEN` 时同时发到 npm（带来源证明）。
- 安装改为 `pnpm add <release 上的 .tgz 链接>`（npm、yarn 同样可用）：装的是编译好的产物，不再需要 `transpilePackages`。
- `CONTRIBUTING.md` 加「发版」一节；测试核对 CHANGELOG 能取出当前版本的一节、README 的安装链接是当前版本。

### 在线演示
- `demo/`：演示页。六组虚构研究走一遍证据阶梯（森林图与汇总菱形、点估计、信天翁、效应方向、证据与缺口），
  每一级写明满足条件的有几项、为什么不是更高一级；下半页的图种菜单可以拨格子的形状，看哪些图能画、画不了的差什么。
  判据与文案全部来自引擎本身；页面不发任何网络请求（CSP 锁死）；中英两种语言、明暗两种配色、手机上按实际宽度排版。
- `pnpm demo` 打成一个自带脚本与样式的 HTML（`demo/dist/index.html`），`pnpm check` 也构建它；
  `test/demo.test.ts` 核对每个场景确实落在它声称的那一级（引擎判据一改，演示对不上就红）。
- `.github/workflows/pages.yml`：`main` 上每次推送重新发布到 GitHub Pages；仓库还没打开 Pages 时只构建、不部署。

## 0.2.0（2026-09-29）

### 破坏性（BREAKING）
- `EvidenceSourceId` 里代表「宿主自己的文章」的那个成员改名为中性的 `'onsite'`（此前是某个具体站点的名字）。这是契约里**唯一**的非加法改动。
  迁移：宿主把自己的记录的 `source` 改成 `'onsite'`，记录 id 前缀随之变成 `onsite:`；按旧 id 存的缓存需要作废重算；
  存了旧 id 的地方（边的两端、链接里的视图状态、书签）一并迁移或做别名；`applyEvidenceFilters` 按 `'onsite'` 认站内记录。
  已经发出去、还在读旧值的客户端，由宿主在自己的接口层按客户端版本转换（引擎的契约里不再出现站点名）。
- 信天翁级（`albatross`）现在真的要求精确 p（`effect.p_value`），与文档和 Harrison et al. 2017 一致；此前只看方向与样本量。
- 汇总判定更严：另要求同一结局方向（`higher_is_better` 都申报且一致，否则 `orientation_unclear`）与同一研究设计（`mixed_designs`）；
  度量 `other` 视为不可合并（`mixed_metrics`）。
- `EvidenceCaveat` 从 `dimensions.ts` 挪进契约（`EVIDENCE_CAVEATS`）；从主入口 `scholar-meta` 导入不受影响。
- OpenAlex 计数里布尔维（撤稿、全球南方）的桶序固定为「真」在前。

### 新增（契约，只做加法）
- 标签绑定 `EvidenceTagBinding`（curated / machine / rejected，带可信度与出处）、绑定候选 `EvidenceBindingSuggestion`、编辑待办队列 `EvidenceBindingQueueItem`、
  外部层状态 `needs_review`、`EvidenceMapData.binding`。
- 站内维度 `ONSITE_DIMENSION_IDS`、站内层 `EvidenceOnsiteCounts`（`EvidenceCountsData.onsite`）、标签共现图 `EvidenceTagGraph`。
- 研究设计词表 `EVIDENCE_STUDY_DESIGNS`；入库问题码 `EVIDENCE_INTAKE_ISSUES`；`effect.p_value`；`EvidenceRecord.tags`；
  `EvidenceCell.provisional`；`EvidenceCountSeries.caveats`；汇总估计 `EvidencePooling.estimate`。
- 各联合类型的运行时数组（`EVIDENCE_CHART_BLOCKERS`、`EVIDENCE_DOWNGRADE_REASONS` …），`EvidenceCountSeries` / `EvidenceOverlap` 的维度泛型参数。

- 图不能画的原因加 `needs_more_onsite`（读占比的图：格子来自站内文章、篇数不到比例门槛）。

### 新增（代码）
- 按形状判图种可用性：`chartAvailabilityFor(shape)`、`chartShapeOf(ctx)`、`ChartShape`（`partition` · `buckets` · `isYear` · `hasCross` ·
  `hasOverlap` · 可选 `sampleOk` · `onsite_n` · `records`）、`MIN_ONSITE_FOR_SHARE_CHARTS`。`chartAvailability(ctx)` 改成薄包装，行为与改写前逐项相同
  （测试把改写前的实现冻结下来，在两万多种组合上逐项比对）；接入方自己的维度按形状判，不必冒充已有维度。
  `needs_more_onsite` 两个来源：站内篇数不到引擎的比例门槛（只挡读占比的四张）；接入方自己的样本门 `sampleOk: false`（挡主题图与清单以外的全部）。
  站内层按文章数用上它。
- 入口吃设置包：`createOpenAlexClient(opts, settings?)`、`createOpenAlexSource(opts, settings?)`（用 `external.dailyCreditBudget`、`external.sampleSize`；
  静态对象、同步函数或现读设置都行，现读设置在每次请求前等它读好；给了的键压过代码选项；认不出的键忽略）；
  `createEvidenceService({ settings })` 同样三种形态都收；`settingsReader`（现读设置过期时在后台重读）。
- 清单：`secrets`（插件要用的密钥，只说建议的环境变量名与交给哪个入口，值永远不进清单；`EVIDENCE_PLUGIN_SECRETS`）；`changelog` 改为仓内相对路径；
  清单代码从 `settings.ts` 挪到 `manifest.ts`（主入口导出不变）。
- 标签层 `src/tags.ts`、学术文章入库与站内层 `src/onsite.ts`、效应量度量注册表 `src/effects.ts`、统计小件 `src/stats.ts`
  （Wilson 区间、比例可靠性门槛、t 分布、REML + HKSJ + 预测区间）。
- 消费端 `src/present.ts`、中英词典 `src/messages.ts`、响应验形 `src/guards.ts`、功能登记表 `src/features.ts`。
- 并入主干上的读者筛选 `applyEvidenceFilters`（主入口新导出）与四级缩放包 `fetchNodeBundle`（同父兄弟走列表、带篇数、翻页）；
  筛选按筛后记录连汇总估计一起重算；缩放包兄弟没取全时带 `partial: true`，服务层不写长缓存；免费路径按实测更正为只有自动补全与主题实体。
- 记录之间的边的生产端 `buildRecordEdges`（主入口新导出）：参考文献 DOI 对出的引用边、站内文章的同标签边，服务层随图谱下发。
- 编辑待办队列：`service.bindingQueue()`（还没有编辑结论的标签，按文章数排，带读者现在看到的状态与机器候选）与 `presentBindingQueue`。
- 新入口：`scholar-meta/service`（门面与端口）、`scholar-meta/http`（Web 标准读口）、`scholar-meta/client`（浏览器客户端）。
- OpenAlex：四级缩放包、按节点取示例、候选主题、按 DOI 取主主题、全量计数装配 `fetchEvidenceCounts`、每日 credit 预算、`createOpenAlexSource`。
- 记录级四张图（阳性率 / 收获 / 信天翁 / 森林）在给了记录时按阶梯同一套判据判定，不再恒灰。
- 文档：`docs/tags.md`（标签方法与参考文献）、`docs/architecture.md`、`docs/integration.md`。

### 清理与闸
- 源码注释、README 与测试里去掉了接入方站点的名字、宿主仓的内部路径、内部设计文档与决策记录的编号。
- 私有词闸 `scripts/check-private-terms.sh`：词表放在不进仓的 `.private-terms`；查文件、未推送的提交信息与提交里加进去的行（先加后删也算），分支名只警告；`--history` 审计全部历史与所有引用名。
- 边界闸：浏览器入口的运行时依赖图里不许有服务端模块（`scripts/check-entry-graph.mjs`）；只有 `openalex.ts` 与 `client.ts` 可以用 `fetch`。
- 提交 `pnpm-lock.yaml`，锁定开发依赖。

### 独立成库
- 打包：tsup 产出五个入口的 ESM + CJS + 类型声明（`pnpm build`），产物闸 `scripts/check-dist.mjs` 核对产物齐全、
  浏览器入口的产物里没有服务端代码；`publishConfig` 让以后 `pnpm publish` 发的是编译产物。去掉 `private`，补齐包元数据，`sideEffects: false`。
- CI：`.github/workflows/check.yml` 在推送到 `main` 与 PR 上跑 `pnpm check`。
- 移动端可移植：标签归一在没有 `String.prototype.normalize` 时不崩；链接校验不用 `URL`；客户端不用 `URLSearchParams`；
  视图模型在没有 `Intl` 时用简化格式。React Native / Hermes 上可以直接用主入口与 `/client`。
- 许可维持 MIT（宽松，允许商业站点直接使用，只需保留版权声明）；README 改为中英两份、结构化并加图。
- `engines.node` 放宽到 ≥ 20。

### 插件化：设置与清单
- 契约加 `EvidenceSettings`（设置项注册表，现 21 项，含下面标签账本的 3 项）、`EvidenceSettingDef`、`EvidencePluginManifest`、`EvidenceManifestDiff`。
- `src/settings.ts`（主入口新导出 `EVIDENCE_SETTINGS`、`defaultSettings`、`validateSettings`、`createLiveSettings`、`isLiveSettings`、
  `buildPluginManifest`、`diffPluginManifests`、`PLUGIN_REPOSITORY`）：接入方后台的插件页按注册表自动生成设置表单；
  值存在接入方的库里，服务与读口每次请求现读（后台 > 代码选项 > 缺省），改了就生效；认不出的键（来自更新版本）忽略不报错。
- `presentSettingsForm`：设置页视图模型（分组、单位、生效方式、问题、认不出的键）。
- 读口按设置开关路由（关掉回 404）、定缓存时长；OpenAlex 每日预算可以传函数，跟着设置现取。
- 仓根 `scholar-meta.manifest.json`：同一份声明的 JSON（带中英文案），`pnpm manifest` 生成，`pnpm check` 核对与源码一致；
  接入方的同步任务从 GitHub 取来，用 `diffPluginManifests` 与已装版本比对。

### 打标签的模型与标签账本
- 契约加 `EVIDENCE_TRUST_TIERS`、`EvidenceTagActor`、`EvidenceTagAssertion`、`EvidenceWorkTag`（`EVIDENCE_WORK_TAG_STATES`）、
  `EvidenceTagChangeRequest`（`EVIDENCE_CHANGE_REQUEST_STATUSES`）、`EVIDENCE_LEDGER_REFUSALS`、`EvidenceTagContribution`（`EVIDENCE_CONTRIBUTION_ISSUES`）；
  `EvidenceWorkTag.request_id`（结论由哪个修改申请审核通过而定）；
  图注加 `model_decided_tags`、`disputed_tags_excluded`；设置加 `ledger.modelMinConfidence`、`ledger.reviewTier`、`ledger.apply`。
- `src/tagging.ts`：模型端口 `EvidenceTagger` 与验形 `runTagger`（归一、受控词表、置信度门槛、上限；模型失败回 null）；
  参考实现 `createVocabularyTagger`；作品 id 归一 `normalizeWorkId`；交换包 `buildTagContribution` / `validateTagContribution`。
- `src/ledger.ts`：裁决 `resolveWorkTags`（每人最新立场、人压过模型；一级之内有经审核的立场就由最近的那条定，否则分歧即争议）、写入闸 `checkAssertion`
  （经审核的结论同级不能直接推翻，要再提申请）、
  修改申请 `openChangeRequest` / `decideChangeRequest` / `withdrawChangeRequest`、存储端口 `TagLedgerStore` 与内存实现、
  门面 `createTagLedger`、`applyWorkTags`（结论用到记录的标签上）、`ledgerPolicyFromSettings`。
- 服务加可选端口 `workTags`（`WorkTagSource`）：标签计数与共现图按裁决后的标签算并带图注；账本取不到回 `unavailable`。
- 视图模型 `presentTagSuggestions`、`presentWorkTags`（经审核的结论标 `reviewed`）、`presentChangeRequests`、`presentContributionIssues`；功能登记表加
  `auto_tagging`、`tag_ledger`、`tag_change_requests`、`tag_contributions`。文档 `docs/tagging.md`。

### 给接入方的约定（写进 README，改之前在这里说明）
- 缩放包的兄弟按 `works_count` 从多到少排（没有篇数的排最后，同数按 id）；此前是外部源列表的缺省顺序。
- `applyEvidenceFilters` 在只看站内时 `sources` 原样保留（加了测试钉住）。
- `src/` 零运行时依赖、零 IO（出网只在 `openalex.ts` 与宿主读口客户端 `client.ts`，`fetch` 都可注入）、不引 `node:*` 与 `process`：
  新增 `pnpm typecheck:src`（`tsconfig.src.json`：只编 `src/`、不带 Node 类型、较严的编译选项），`pnpm check` 与 CI 都跑。

### 边界与同步
- `CONTRIBUTING.md`：这个仓装什么、不装什么（接入方的同步 / 耦合规则、适配层、产品与项目文档一律放在接入方自己的仓里），
  公开的不只是文件（分支名、提交信息、PR 文字），接口与同步规则，写功能的规矩，多会话协作。`CLAUDE.md` 导入它。
- 同步钩子：契约版本 `EVIDENCE_CONTRACT_VERSION`；公开接口清单快照 `test/__snapshots__/api-surface.test.ts.snap`（清单一变 CHANGELOG 必写）。
- OpenAlex 真实 API 冒烟测试 `test/openalex.live.test.ts`（缺省跳过，`OPENALEX_LIVE=1` 才跑）。
