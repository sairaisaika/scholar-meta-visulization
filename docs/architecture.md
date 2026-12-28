# 架构：五层、两端、一张登记表

```
┌──────────── 契约 src/types.ts（零导入，可整份拷走）──────────────┐
│  EvidenceRecord · EvidenceMapData · EvidenceCountsData · EvidenceTagBinding · EvidenceTagGraph …  │
└──────────────────────────────────────────────────────────────┘
       ▲ 生产端（服务端）                         消费端（浏览器）▼
┌─ 纯判据与纯生产 ─────────────┐           ┌─ 视图模型 ──────────────┐
│ ladder  charts  dimensions   │           │ present  messages       │
│ effects stats  tags  onsite  │           │ guards                  │
└──────────────┬──────────────┘           └───────────▲────────────┘
┌─ 外部源适配 ─┴──────────────┐                        │
│ openalex  openalex-*         │                        │
└──────────────┬──────────────┘                        │
┌─ 门面与端口 ─┴──────────────┐   HTTP   ┌─ 客户端 ───┴────────────┐
│ service  service-*  ports    │ ───────▶ │ client                  │
│ http  http-routes  routes    │          │（只打宿主自己的 API）    │
└──────────────────────────────┘          └─────────────────────────┘
```

| 入口 | 模块 | 在哪跑 | 会不会出网 |
|---|---|---|---|
| `scholar-meta` | types · ladder · charts · dimensions · effects · appraisal · stats · tags · onsite（只逐名转出；实现在 onsite-article · onsite-intake · onsite-counts）· filters · tagging · ledger（裁决与审核的规则）· ledger-store（存储端口与门面）· community（只逐名转出；实现在 community-decide（行的来龙去脉在 community-row，认可算给哪个值在 community-claim）· community-export · community-ports · community-refresh · community-shards）· frames（分组与分圈；概念词表的索引与校验在 frames-vocabulary，认研究设计的写法在 frames-design）· settings · manifest · messages · present（只逐名转出；实现按界面分在 present/ 目录）· guards · features | 任何地方 | 不会 |
| `scholar-meta/client` | client（+ guards · routes） | 浏览器 | 只打宿主自己的读口 |
| `scholar-meta/service` | service（装配）· service-api · service-config · service-cache · service-context · service-records · service-external · service-read · service-bindings · ports | 服务端 | 通过外部源端口 |
| `scholar-meta/http` | http（方法、地址、设置、缓存头）· http-routes（以路由名为键的分发表）· routes（路由表，客户端也引） | 服务端 | 不直接出网 |
| `scholar-meta/openalex` | openalex（传输，唯一出网处）· openalex-types · openalex-meta · openalex-taxonomy · openalex-candidates · openalex-works · openalex-group-by · openalex-counts · openalex-client · openalex-source | 服务端 | 会（OpenAlex） |

---

## 每个功能都有生产端与消费端

下表与 `src/features.ts` 的 `EVIDENCE_FEATURES` 逐行对应；`test/features.test.ts` 核对两端的导出真实存在、payload 是契约里的类型、读口在服务端与客户端都有且没有孤儿读口；`test/docs.test.ts` 核对这张表没漏掉任何一个功能。

| 功能 | 谁看 | 两端之间流的契约 | 生产端 | 消费端 | 读口 |
|---|---|---|---|---|---|
| `synthesis_table` | 编辑 | `EvidenceRecord` | `intakeOutcomeRows`（上下文为编辑配置） | `buildSynthesisTable` | —（纯函数，多结局分面；不新增读口） |
| `community_records` | 读者 | `EvidenceRecord` | `service.getTagMap` / `getNodeMap`（接了社区端口且设置 `community.apply` 为 `tags_and_records` 时，社区作品作为 `source: 'community'` 的记录并入） | `presentEvidenceMap` | 随 `/map` |
| `work_card` | 作者 | `EvidenceWorkCard` | `workCardOf`（`createOpenAlexClient().fetchWorkCard` 取单篇作品后转成名片） | `presentWorkCard` | —（标注平台的页面与 Action） |
| `ladder_gap` | 作者 | `EvidenceLadderGap` | `describeLadderGap` | `presentLadderGap` | —（标注页的预览） |
| `frame_preview` | 作者 | `EvidenceFrameChange` | `previewFrameChange`（`summarizeFrames` 前后两份） | `presentFrameChange` | —（同上） |
| `tagging_quality` | 编辑 | `EvidenceTagQuality` | `scoreTagSets`（建议对标准答案；单选项另有 `scoreLabelAgreement`） | `presentTagQuality` | —（标注平台的质量表；标准答案由使用方提供） |
| `study_frames` | 作者 | `EvidenceFrameNeighborhood` | `alignStudyFrames`（框架由 `studyFrameOf` / `studyFrameFromCommunity` 从标签与概念词表得出；要算整池每一篇的邻居时用 `alignStudyFramePool`，结果逐字相同、只是快） | `presentFrameNeighborhood` | —（标注平台的作品页；只圈研究、不合并数字） |
| `community_export` | 编辑 | `EvidenceCommunityWork` | `readCommunityExport`（社区导出验形） | `presentCommunityWork` | —（标注平台的页面；宿主用 `createCommunityPorts` 装进端口） |
| `evidence_map` | 读者 | `EvidenceMapData` | `service.getTagMap` | `presentEvidenceMap` | `GET /map?tag=` |
| `node_map` | 读者 | `EvidenceMapData` | `service.getNodeMap` | `presentEvidenceMap` | `GET /map?level=&id=` |
| `node_children` | 读者 | `EvidenceTopic` | `service.getNodeMap`（外部树经 `ExternalEvidenceSource.children`；主题往里是编辑绑到它的站内标签） | `presentNodeChildren` | 随 `/map?level=&id=` |
| `work_details` | 读者 | `EvidenceRecord` | `createOpenAlexSource`（示例作品带 `venue`、`oa_url`、`topics`、`cites`） | `presentWorks` | 随 `/map` |
| `record_facets` | 读者 | `EvidenceTopicRef` | `service.getNodeMap` / `getTagMap`（记录上的主题、标签、来源） | `presentRecordFacets` | 随 `/map` |
| `evidence_view` | 读者 | `EvidenceViewDecision` | `pickEvidenceView` | `presentView` | 随 `/map` |
| `pooling` | 读者 | `EvidencePooling` | `poolEvidence` | `presentView` | 随 `/map` |
| `pooling_sensitivity` | 读者 | `EvidencePoolingSensitivity` | `poolEvidence` | `presentView` | 随 `/map` |
| `risk_of_bias` | 读者 | `EvidenceRiskOfBias` | `checkRiskOfBias`（入库时由 `intakeArticle` 调） | `presentRiskOfBias` | 随 `/map`（在记录上） |
| `certainty` | 读者 | `EvidenceCertainty` | `checkCertainty`（服务层经 `CertaintySource` 取来后调） | `presentCertainty` | 随 `/map` |
| `tag_binding` | 读者 | `EvidenceTagBinding` | `resolveTagBinding` | `presentBinding` | 随 `/map` |
| `record_edges` | 读者 | `EvidenceEdge` | `buildRecordEdges`（站内申报的参考文献 + 外部作品的 `cites`） | `presentEvidenceMap`、`presentWorks` | 随 `/map` |
| `citation_purpose` | 读者 | `EvidenceCitationPurpose` | `intakeArticle` 验形（参考文献申报的用途，认 CiTO 名称）→ `buildRecordEdges` 带到引用边上 | `presentCitations`、`presentArticleContext` | 随 `/map`（在引用边上） |
| `article_context` | 读者 | `EvidenceMapData` | `service.getTagMap` / `getNodeMap`（记录 + 引用边） | `presentArticleContext` | 随 `/map` |
| `external_counts` | 读者 | `EvidenceCountsData` | `fetchEvidenceCounts` | `presentCounts` | `GET /counts` |
| `chart_availability` | 读者 | `EvidenceChartAvailability` | `chartAvailability` | `presentChartMenu` | 随 `/counts`、`/tags/counts` |
| `onsite_counts` | 读者 | `EvidenceOnsiteCounts` | `countOnsiteLayer` | `presentOnsiteCounts` | `GET /tags/counts` |
| `tag_graph` | 读者 | `EvidenceTagGraph` | `buildTagGraph` | `presentTagGraph` | `GET /tags/graph` |
| `review_gate` | 读者 | `EvidenceMapData`（`onsite_pending`；站内层与共现图的 `pending`） | `applyReviewGate`（服务层按设置 `onsite.reviewGate` 调） | `presentEvidenceMap`、`presentOnsiteCounts`、`presentTagGraph` | 随 `/map`、`/tags/counts`、`/tags/graph` |
| `article_intake` | 作者 | `EvidenceIntakeIssue` | `intakeArticle` | `presentIntakeIssues` | —（宿主的文章编辑器里调） |
| `binding_suggestions` | 编辑 | `EvidenceBindingSuggestion` | `service.suggestBindings` | `presentBindingSuggestions` | —（宿主的后台路由，要鉴权） |
| `binding_queue` | 编辑 | `EvidenceBindingQueueItem` | `service.bindingQueue` | `presentBindingQueue` | —（同上） |
| `curation` | 编辑 | `EvidenceTagBinding` | `service.curate` | `presentBinding` | —（同上） |
| `auto_tagging` | 编辑 | `EvidenceTagAssertion` | `runTagger` | `presentTagSuggestions` | —（接入方的打标签流程） |
| `tag_ledger` | 编辑 | `EvidenceWorkTag` | `resolveWorkTags` | `presentWorkTags` | —（接入方托管的账本） |
| `tag_change_requests` | 编辑 | `EvidenceTagChangeRequest` | `decideChangeRequest` | `presentChangeRequests` | —（同上，要鉴权） |
| `tag_contributions` | 编辑 | `EvidenceTagContribution` | `buildTagContribution` | `validateTagContribution` | —（接入方收包的写口，要鉴权） |
| `plugin_settings` | 编辑 | `EvidenceSettings` | `validateSettings` | `presentSettingsForm` | —（接入方后台的插件页） |
| `plugin_manifest` | 编辑 | `EvidencePluginManifest` | `buildPluginManifest` | `diffPluginManifests` | —（接入方的同步任务） |

最底层还有一环：生产端下发的每一个**键**（图注限定、画不了的原因、降级原因、绑定状态、入库问题、研究设计……）在词典里都有一句人话（`messages.ts` 是转出口；文案按主题分在 `src/messages/sections/` 与 `src/messages/text/`，同一组键中文在上、英文紧跟在下，`src/messages/builtin.ts` 按固定的键序拼成整本）。词典的每一节都是 `Record<契约联合类型, string>`，契约加一个键而词典没跟上，`tsc` 直接报错。

---

## 扩展点：加一样东西 = 加一行

图种到图注限定这六行在副本里真的各加过一样：只改列出来的文件，`pnpm typecheck` 通过；少改一个就失败；其余几行照代码写（契约文件都是 `src/types.ts`，表里不重复写路径）。词典每一处都是中文与英文两句，在同一个文件里上下挨着。

| 要加 | 契约里 | 引擎里 | 词典里（`src/messages/sections/`） | 漏了什么会红 |
|---|---|---|---|---|
| 一种图 | `EVIDENCE_CHART_KINDS` | `src/charts.ts` 的 `EVIDENCE_CHARTS` 一行判据 | `charts.ts` 的 `chart`；用到新的画不了的原因时加 `blocker` | `tsc`（`test/charts.test.ts` 里那张对照表也要加一行）；`chartsMatchContract` 测试 |
| 一个外部维度 | `EVIDENCE_DIMENSION_IDS` | `src/dimensions.ts` 的 `EVIDENCE_DIMENSIONS` 一行（互斥？分母？图注？） | `dimensions.ts` 的 `dimension` | `tsc`；`dimensionsMatchContract` 测试 |
| 一个站内维度 | `ONSITE_DIMENSION_IDS` | `src/onsite-counts.ts` 的 `ONSITE_DIMENSIONS` 一行 | 同上 | `tsc`；`onsiteDimensionsMatchContract` 测试 |
| 一种效应量度量 | 联合 `EvidenceEffectMetric` 与表 `EVIDENCE_EFFECT_METRICS` 各加一项 | `src/effects.ts` 的 `EFFECT_METRICS` 一行（无效应值？合法范围？分析尺度？）；`src/effect-traits.ts` 的 `EFFECT_TRAITS` 一行（至少印几位小数？可以配哪几类结局？） | `study.ts` 的 `metric` | `tsc`（`test/effects.test.ts` 里小数位与结局两张对照表也要各加一行）；`effectMetricsMatchContract` 测试 |
| 一级视图 | 联合 `EvidenceViewKind` 与表 `EVIDENCE_VIEW_LADDER` 各加一项 | `src/ladder.ts` 两处：`EVIDENCE_VIEWS` 一行（要求什么、至少几条）、`REQUIRED_FIELDS` 一行（「到这一级还缺什么」按它数） | `ladder.ts` 的 `view`；用到新的降级原因时加 `downgrade` | `REQUIRED_FIELDS` 与词典由 `tsc` 查（`test/contract-tables.test.ts` 的对照表、演示页 `demo/src/i18n.ts` 的中英两处也要加）；`EVIDENCE_VIEWS` 编译器不查，靠 `viewLadderMatchesContract` 测试 |
| 一条图注限定 | `EVIDENCE_CAVEATS` 一项 | 下发它的那一处（维度的限定写在维度表里） | `caveats.ts` 的 `caveat` | 词典由 `tsc` 查；忘了下发**没有检查会提醒** |
| 一个外部文献源 | `EvidenceSourceId` 加一个成员 | 新写一个文件实现 `ExternalEvidenceSource`（`src/ports.ts`）；约定 null＝没问成、[]＝没有 | — | 端口少写一个方法由 `tsc` 查；null 与 [] 分没分清**没有检查会自动提醒**，要给新适配器跑一遍 `test/provider-contract.ts` 里的合约 |
| 一种语言（宿主自带） | — | 不改本仓：写一份 `EvidenceMessageCatalog`，用 `{ messages }` 传给 `present*` | — | 类型要求必填的节与键都写；可选的模板句没写就回落到内置文案 |
| 一种语言（内置） | — | `src/messages/catalog.ts` 的 `EvidenceLocale`；`src/messages/builtin.ts` 拼一本并让 `getMessages` 认得它；另有两处按 `zh` 前缀判断：`src/present/context.ts` 的 `joinList`、`src/synthesis.ts` 的标签取名；`src/manifest.ts` 的插件清单只写中英两种 | `sections/` 与 `text/` 的每一片 | 词典与 `EVIDENCE_MESSAGES` 由 `tsc` 查；语言判断与插件清单**没有检查会提醒**。眼下结构闸与 `test/messages-keys.test.ts` 都写死「一片恰好是中英一对」，要先改这两道检查 |
| 一个功能 | 两端之间流动的类型 | `src/features.ts` 的 `EVIDENCE_FEATURES` 一行、生产端、消费端（视图函数放 `src/present/` 里那一类界面的文件，再从 `src/present.ts` 逐名转出） | 视情况 | `test/features.test.ts`、`test/docs.test.ts` |
| 一条读口 | 载荷类型 | `src/routes.ts` 一行；`src/http-routes.ts` 的分发表一行；`src/client.ts` 的 `RouteData` 与验形表各一行 | — | `tsc`；结构闸查路径没有写在别处 |

## 边界与同步

这个仓只装与接入方无关的东西；接入方的同步规则、耦合规则、适配层与产品 / 项目文档放在接入方自己的仓里（规则全文见 [CONTRIBUTING.md](../CONTRIBUTING.md)）。
本仓给接入方的同步钩子有三个：

| 钩子 | 在哪 | 接入方怎么用 |
|---|---|---|
| 契约版本 | `EVIDENCE_CONTRACT_VERSION`（`src/types.ts`） | 拷贝契约后逐字节比对，并核对版本号 |
| 公开接口清单 | `test/__snapshots__/api-surface.test.ts.snap` | 只依赖清单里的名字；清单一变 CHANGELOG 必写 |
| 迁移说明 | `CHANGELOG.md` 每一版的「破坏性」一节 | 升级前照着改 |

## 闸

`pnpm check` 依次跑：

1. `tsc`：契约联合类型 ↔ 词典的完整性在这里查；
2. `scripts/check-boundary.sh`：`src/` 里不许有宿主框架与环境变量；浏览器入口的**运行时**依赖图里不许有服务端模块（`check-entry-graph.mjs`；服务端模块按文件名认：`service`、`openalex`、`http` 三个入口与名字以 `service-`、`openalex-`、`http-` 开头的文件），`src/` 里不许有运行时循环引用，子目录里不放 `index.ts`（引用从语法树里取，动态 `import()` 也算，只引类型的不算）；只有 `src/openalex.ts` 与 `src/client.ts` 可以用 `fetch`（查整个 `src/`，含子目录）；
3. `scripts/check-structure.mjs`：`src/` 的函数不超过 80 行、文件代码不超过 400 行、行宽不超过 160 列，登记过的规则只定义一处（读口路径的字面量只许写在 `src/routes.ts`，没有预算），门面文件只逐名转出，文件之间的引用不成环（只引类型的也算）。函数、文件、门面、路径与环都是硬上限，没有预算；唯一的口子是因为性能不拆的函数，在 `scripts/structure/budget.json` 的 `exceptions` 里写明行数、原因与基准数据。同一个文件里还记着今天欠着的超宽行与不止一处的规则：必须与实测一致，只许变小，也不许比基线（缺省 `origin/main`）的那一份宽，有超宽行的文件或登记过的函数搬家在 `moved` 里登记；CI 推主干时基线取最近一次检查通过的提交；
4. `scripts/check-private-terms.sh`：宿主私有词（词表放在不进仓的 `.private-terms`）不许出现在会被提交的文件、未推送的提交信息、未推送提交里加进去的行里；分支名只警告；`--history` 审计全部历史与引用名；
5. `jest`：注册表与契约同源、功能两端都在、数值与 scipy 对过、每条诚实规则一个测试；
6. `pnpm build`：tsup 打出五个入口的 ESM + CJS + 类型声明，`scripts/check-dist.mjs` 核对产物齐全、浏览器入口的产物里没有服务端代码、只引一个与词典无关的函数时打出来的包里没有词典的文案（摇得掉）。

CI（`.github/workflows/check.yml`）在每次推送到 `main` 与每个 PR 上跑同一条 `pnpm check`。

## 客户端诊断消费方式

既有图谱/计数生产端及领域 payload 不变，`scholar-meta/client` 新增 createEvidenceResultClient 作为同一数据的诊断消费路径；旧 createEvidenceClient 包装该实现。五方法仍对应既有四路由，不增加 EVIDENCE_FEATURES 的领域功能 ID。SDK 结果类型放在 client.ts，不改自包含领域契约；验收见 test/client-result.test.ts 与安装包类型消费。
