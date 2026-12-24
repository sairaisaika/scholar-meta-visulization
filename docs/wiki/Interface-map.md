# 接口影响地图

本页记录当前实现的接缝，不是新接口设计。源码位置由 [工程路由](Engineering-entry.md) 即时解析；每节同时给声明、实现、下游、规则与验证。以下测试是改动时应跑的检查，不代表未来改动已通过。

<a id="external-source"></a>
## 外部文献源端口

- 声明：`src/ports.ts::ExternalEvidenceSource`、`ExternalNodeBundle`，数据形状在 `src/types.ts`。
- 实现：`src/openalex.ts::createOpenAlexSource`（端口的每个方法对到客户端的哪个方法在 `src/openalex-source.ts::openAlexSourceOver`）；分组计数由 `src/openalex-counts.ts::fetchEvidenceCounts` 负责。
- 下游：`src/service.ts::createEvidenceService` 组合到 getTagMap/getNodeMap/getCounts；前端消费 EvidenceMapData / EvidenceCountsData，不直接消费外部 API JSON。
- 必需能力：id、suggestTopics、nodeBundle、sampleWorks；可选能力：children、counts、topicsForDois、nodeLookup（分得出「没有这个节点」与「没问成」）。新增源不能假定所有可选方法都存在。
- 规则：null 是取数失败，成功空数组是没有结果；sampleWorks 是示例，counts 才是声明范围的全量计数；partial 分类包不能写长缓存。
- 改动影响：端口声明 → 适配器 → 服务能力降级 → guards/present → 契约和快照。不要只实现一个 HTTP 请求便宣称新源可用。
- 检查：`pnpm exec jest --runInBand test/service.test.ts test/openalex.test.ts test/openalex-counts.test.ts test/integration.test.ts`。
- 边界：类型中列出来源不代表适配器已实现；当前只有 OpenAlex 实现。新源真实返回与配额仍需另做 live 验证。


**章节来源**（`external-source`）：`src/ports.ts :: export interface ExternalEvidenceSource`、`src/openalex.ts :: export function createOpenAlexSource`、`src/openalex-counts.ts :: export async function fetchEvidenceCounts`、`src/service.ts :: export function createEvidenceService`。当前行号见[生成索引](route-index.md)，失败分类和未知项见 `routes.json` 对应契约。

<a id="external-transport"></a>
## 外部请求、预算与限流

- 声明/实现：`src/openalex-types.ts::OpenAlexOptions`、`src/openalex.ts::createOpenAlexClient`、`isFreeOpenAlexPath`；这是外部请求层，不是 HTTP 读者路由。请求、限流重试与日预算只在 `src/openalex.ts` 的 `getJson`；各组查询在 `src/openalex-{taxonomy,candidates,works,group-by}.ts`，把传输当参数收，客户端的方法表在 `src/openalex-client.ts::bindOpenAlexClient`。
- 下游：createOpenAlexSource 及其计数请求；有效设置由 settingsReader 接入，记录 credit 的回调是 onCredits。
- 规则：密钥由宿主注入，仅服务端；失败不伪装成空集；budget 是实例内 UTC 日统计，直接不传则不限额；并发和多实例不是全局硬限额。
- 改动影响：新增取消、重试、共享预算等能力时，需要先设计宿主端口，保持 `src/` 无运行时依赖、无 process/node 引用；浏览器不能运行时依赖此层。
- 检查：`pnpm exec jest --runInBand test/openalex.test.ts test/openalex-counts.test.ts test/settings.test.ts`；再跑 `pnpm check:boundary` 与 `pnpm build`。
- 边界：此页不声称存在共享预算端口或新取消接口，也不保证第三方今天的费用。


**章节来源**（`external-transport`）：`src/openalex-types.ts :: export interface OpenAlexOptions`、`src/openalex.ts :: export function createOpenAlexClient`、`src/openalex.ts :: export function isFreeOpenAlexPath`。当前行号见[生成索引](route-index.md)，失败分类和未知项见 `routes.json` 对应契约。

<a id="host-ports"></a>
## 宿主依赖与注入

| 声明（均在 src/ports.ts） | 关键操作 | 谁依赖它 / 失败意义 |
|---|---|---|
| OnsiteArticleSource | listArticles({ tagKeys? }) | 服务文章读取，必须含公开文章及账本新增标签的召回 |
| TagBindingStore | get / listByTopic / put，getMany 可选 | 服务主题绑定；不能与论文标签账本混淆 |
| EvidenceCache | get / set，delete 可选 | 外部缓存与派生图；缓存故障不等于没有研究 |
| WorkTagSource | forWorks | 服务应用裁决；不可用不能退回原始标签凑数 |
| CertaintySource | forScope | [] 无评级；null/抛错取不到评级；不自动评 GRADE |

装配点是 `src/service-api.ts::EvidenceServiceOptions`、`src/service.ts::createEvidenceService`。对应内存实现也在 ports.ts，标签账本存储另在 `src/ledger-store.ts::TagLedgerStore`。内存缓存不是数据库或分布式一致性保证。

更换存储通常只需宿主实现端口，不需要改公共契约；新增引擎能力才考虑端口扩展。缓存失效、事务和身份授权需要写清宿主责任。检查：`pnpm exec jest --runInBand test/ports.test.ts test/service.test.ts test/sync.test.ts`。真实数据库事务不能用内存测试证明。


**章节来源**（`host-ports`）：`src/ports.ts :: export interface OnsiteArticleSource`、`src/ports.ts :: export interface TagBindingStore`、`src/ports.ts :: export interface EvidenceCache`、`src/ports.ts :: export interface WorkTagSource`、`src/ports.ts :: export interface CertaintySource`、`src/service.ts :: export interface EvidenceServiceOptions`、`src/service.ts :: export function createEvidenceService`。当前行号见[生成索引](route-index.md)，失败分类和未知项见 `routes.json` 对应契约。

<a id="public-api"></a>
## 公共服务、HTTP 与客户端

```mermaid
sequenceDiagram
  participant C as createEvidenceClient
  participant H as createEvidenceHandler
  participant S as createEvidenceService
  participant P as 宿主和外部源端口
  C->>H: 四个 GET 读口
  H->>S: 校验参数后调用对应方法
  S->>P: 按能力读取
  P-->>S: 数据或失败
  S-->>H: ServiceResult
  H-->>C: 数据或状态码和 error
  C-->>C: guard 通过返回数据 否则 null
```

**图表来源**：public-api 路由的 service、handler、client 声明与实现；图只概括分层，具体失败路径见[交互时序](System-views.md#sequence)。

声明：`src/service-api.ts::EvidenceService`、`ServiceResult`、`ServiceError`（由 `src/service.ts` 逐名转出）。路由表：`src/routes.ts::EVIDENCE_ROUTES`（唯一的定义处；`src/http.ts` 以 `EVIDENCE_ROUTES`、`src/client.ts` 以 `EVIDENCE_CLIENT_ROUTES` 转出同一份）。HTTP 实现：`src/http.ts::createEvidenceHandler` 管方法、地址、设置、缓存头与兜底；每条读口由哪个开关管、怎么验参数、调服务的哪个方法在 `src/http-routes.ts::READ_ROUTES`（以路由名为键的分发表）。客户端：`src/client.ts::createEvidenceClient`；验形函数在 `src/guards.ts`，客户端按路由名取（`client.ts` 里的 `ROUTE_GUARDS`）。加一条读口＝路由表加一行、分发表加一行加一个处理函数、验形表加一行，漏了后两样类型检查不过。

精确返回和参数见[接入指南](../integration.md)第 3、4、11 节。规则：服务 data/error 联合、HTTP 数据正文与状态、旧客户端 data/null 是三种不同边界；四个公共读口不承载编辑写入。改错误模型必须检查三层，并保持现有调用者兼容；不能只改类型或把全部失败变成“零研究”。

检查：`pnpm exec jest --runInBand test/http.test.ts test/integration.test.ts test/features.test.ts test/api-surface.test.ts`；只动路由表或分发表时另跑 `test/routes.test.ts` 与 `test/http-dispatch.test.ts`。package 检查另验证安装后链路。客户端 guard 验形通过不等于真实第三方数据已核实。


**章节来源**（`public-api`）：`src/service.ts :: export interface EvidenceService {`、`src/service.ts :: export type ServiceResult<`、`src/service.ts :: export type ServiceError =`、`src/http.ts :: export function createEvidenceHandler`、`src/routes.ts :: export const EVIDENCE_ROUTES =`、`src/http-routes.ts :: export const READ_ROUTES:`、`src/client.ts :: export function createEvidenceClient`、`src/client.ts :: EVIDENCE_ROUTES as EVIDENCE_CLIENT_ROUTES`。当前行号见[生成索引](route-index.md)，失败分类和未知项见 `routes.json` 对应契约。

<a id="tag-normalization"></a>
## 标签键与主题绑定

定位：`src/tags.ts::normalizeTag`、`groupTags`、`resolveTagBinding`、`createCuratedBinding`、`MACHINE_BINDING_POLICIES`；服务编辑方法在 `src/service-bindings.ts` 的 suggestBindings/curate/bindingQueue（签名在 `src/service-api.ts::EvidenceService`）。

两类键不能混淆：论文标签键由归一得到，主题键是 source:external_id。归一不是语义同义词合并；编辑确认/否决优先于机器候选，机器结果保留未确认出处。

归一规则变化会同时影响文章查询索引、绑定键、账本 tag_key、缓存键、共现和历史断言。不能只更新 normalizeTag 就发布；先定义键迁移和冲突策略，再检查原存储键与新查询是否一致。当前没有自动历史键迁移工具。

检查：`pnpm exec jest --runInBand test/tags.test.ts test/service.test.ts test/onsite.test.ts test/regression.test.ts`。模型标签验形和账本裁决另走下面两节，不在主题绑定函数内完成。


**章节来源**（`tag-normalization`）：`src/tags.ts :: export function normalizeTag`、`src/tags.ts :: export function resolveTagBinding`、`src/tags.ts :: export function createCuratedBinding`、`src/tags.ts :: export const MACHINE_BINDING_POLICIES`。当前行号见[生成索引](route-index.md)，失败分类和未知项见 `routes.json` 对应契约。

<a id="tagger-contribution"></a>
## 模型接口与贡献包

定位：`src/tagging.ts::EvidenceTagger`、`runTagger`、`normalizeWorkId`、`buildTagContribution`、`validateTagContribution`、`createVocabularyTagger`。交换数据类型在 `src/types.ts::EvidenceTagContribution`。

调用链：宿主模型 → runTagger 验形 → 贡献包（可选）→ 收包方验形 → ledger.submitSuggestions → 裁决 → 服务图谱。模型建议本身不等于 present 标签；归一与置信门槛后仍要经过账本策略。

规则：null 为失败，空建议为成功空结果；词表 null 与 [] 含义不同；版本要保留；贡献包验形不是账号认证。当前置信度 null 不会仅因数字门槛被排除，要改成“缺值拒收”就是行为变化。

检查：`pnpm exec jest --runInBand test/tagging.test.ts test/sync.test.ts test/api-surface.test.ts`。不能凭受控词表基线测试宣称外部模型质量合格。


**章节来源**（`tagger-contribution`）：`src/tagging.ts :: export interface EvidenceTagger {`、`src/tagging.ts :: export async function runTagger`、`src/tagging.ts :: export function validateTagContribution`、`src/tagging.ts :: export function buildTagContribution`、`src/tagging.ts :: export function normalizeWorkId`。当前行号见[生成索引](route-index.md)，失败分类和未知项见 `routes.json` 对应契约。

<a id="ledger-policy"></a>
## 裁决规则与审核状态

定位：`src/ledger.ts::LedgerPolicy`、`DEFAULT_LEDGER_POLICY`、`resolveWorkTags`、`checkAssertion`、`openChangeRequest`、`decideChangeRequest`、`withdrawChangeRequest`；`src/ledger-store.ts::TagLedgerStore`、`createTagLedger`。

规则说明见[打标签与账本专题](../tagging.md)。最高有效层级、断言者最新立场、同级争议、经审核立场优先和禁止自审必须一起评估。不要把“改最低置信度”误当成只改一个默认数字：它可能改变历史断言当前生效结果。

```mermaid
flowchart LR
  A[新增或移除断言] --> G{checkAssertion}
  G -->|允许| R[resolveWorkTags]
  G -->|需申请| Q[openChangeRequest]
  Q --> D[decideChangeRequest]
  Q --> W[withdrawChangeRequest]
  D -->|通过并写审核断言| R
  D -->|拒绝| U[保持原裁决]
```

**图表来源**：ledger-policy 路由中的 checkAssertion / resolveWorkTags / decideChangeRequest，以及 `src/ledger.ts::openChangeRequest/withdrawChangeRequest`；持久化顺序另见[申请状态](System-views.md#state-machine)。

这是决策流程，不宣称数据库事务已实现。修改审核规则还需检查存储原子性、身份来源及重复请求策略；这些未知项不能从函数名推断。检查：`pnpm exec jest --runInBand test/sync.test.ts test/ledger.test.ts test/settings.test.ts`。


**章节来源**（`ledger-policy`）：`src/ledger.ts :: export interface LedgerPolicy`、`src/ledger.ts :: export function resolveWorkTags`、`src/ledger.ts :: export function checkAssertion`、`src/ledger.ts :: export function decideChangeRequest`、`src/ledger-store.ts :: export interface TagLedgerStore`、`src/ledger-store.ts :: export function createTagLedger`。当前行号见[生成索引](route-index.md)，失败分类和未知项见 `routes.json` 对应契约。

<a id="ledger-integration"></a>
## 裁决怎样进入文章与图谱

定位：`src/ports.ts::WorkTagSource`、`OnsiteArticleSource` → `src/ledger.ts::applyWorkTags` → `src/service-records.ts::onsiteRecords`（由 `src/service.ts::createEvidenceService` 装配）。`onsite.reviewGate` 是另一条筛选规则，实现在 `src/onsite-intake.ts::applyReviewGate`。

当前服务内部 `onsiteRecords` 的顺序：先召回文章 → 验形 → 取账本结论 → 按 merge/ledger_only 应用 → 按生效标签筛选 → 应用审阅门槛并统计 pending → 下游计数/图谱。路由同时定位这个内部函数，避免只跳到数百行的服务工厂开头。它不是公开导出；只用于维护服务实现，宿主不能调用它。

规则：只从旧 tags 查询会漏掉仅账本新增的标签；disputed/absent 不计入；账本失败不是允许回退的空账本；资格变化后还要处理服务与 HTTP 缓存。检查：`pnpm exec jest --runInBand test/sync.test.ts test/service.test.ts test/onsite.test.ts test/integration.test.ts`。


**章节来源**（`ledger-integration`）：`src/ledger.ts :: export function applyWorkTags`、`src/ports.ts :: export interface WorkTagSource`、`src/service.ts :: export function createEvidenceService`、`src/onsite-intake.ts :: export function applyReviewGate`、`src/service.ts :: async function onsiteRecords(`。当前行号见[生成索引](route-index.md)，失败分类和未知项见 `routes.json` 对应契约。

<a id="settings-contract"></a>
## 配置接口与热更新

定位：`src/settings.ts::EVIDENCE_SETTINGS`、`validateSettings`、`createLiveSettings`、`ledgerPolicyFromSettings`、`settingsReader`；契约在 `src/types.ts::EvidenceSettings`，展示清单由 `src/manifest.ts::buildPluginManifest` 构建。

设置不是只改默认值：类型 → 注册表 → messages 中英文 → manifest → 消费入口 → 缓存/同步时机都要对应。有效 provided 值优先于代码选项；live 同步路径可能先用旧值；方法门槛不是普通设置。

检查：`pnpm exec jest --runInBand test/settings.test.ts test/features.test.ts`，然后 `pnpm build` 核对清单；刻意新增设置须重新生成 manifest。此处不提供不存在的后台存储 UI。


**章节来源**（`settings-contract`）：`src/settings.ts :: export const EVIDENCE_SETTINGS:`、`src/settings.ts :: export function validateSettings`、`src/settings.ts :: export function createLiveSettings`、`src/settings.ts :: export function ledgerPolicyFromSettings`、`src/settings.ts :: export function settingsReader`、`src/manifest.ts :: export function buildPluginManifest`。当前行号见[生成索引](route-index.md)，失败分类和未知项见 `routes.json` 对应契约。

<a id="compatibility"></a>
## 对外导出与规则变更

定位：`src/types.ts::EVIDENCE_CONTRACT_VERSION`、`src/features.ts::EVIDENCE_FEATURES`、`src/index.ts` 与五入口 `package.json` exports / publishConfig。API 快照是运行时导出，不能代替 TypeScript 类型兼容检查。

接口改动清单：契约字段/联合 → 声明与实现 → guards → present/messages → 功能表/路由 → 包入口 → 类型与行为快照 → CHANGELOG/迁移 → Wiki。按改动实际涉及部分处理，不为纯文档修改升级契约版本。

现行版本规则以[贡献规则](../../CONTRIBUTING.md)第三、四、七节为准：契约只做加法；0.x 破坏性变更随次版本并写迁移；公开接口或行为变化更新 CHANGELOG；改 types.ts 更新契约版本。不要为消除测试失败直接无审阅地更新快照。

检查：`pnpm exec jest --runInBand test/api-surface.test.ts test/regression.test.ts test/features.test.ts test/contract-tables.test.ts test/release.test.ts`，并做 `pnpm typecheck:src`、`pnpm check:package`。完整发布前检查是 pnpm check；Windows 上安装包闸修过的两处见[客户端诊断的结束对照](Client-diagnostics.md#结束对照2026-10-17)。

**章节来源**（`compatibility`）：`src/types.ts :: export const EVIDENCE_CONTRACT_VERSION`、`src/features.ts :: export const EVIDENCE_FEATURES`。当前行号见[生成索引](route-index.md)，失败分类和未知项见 `routes.json` 对应契约。

## 从声明继续到真正编辑点

跨接口改动先用[紧凑入口](Interface-change-playbook.md)。机器路由现已补充：外部请求 `getJson`；宿主缓存/召回 `cached/onsiteRecords`；公共错误 `http.done/client.get/service.guard`；模型与贡献包共用 `sanitizeSuggestions`；账本 `write/decide`；根入口导出锚点。这些位置中，cached、onsiteRecords、service.guard 是内部模块函数（不从入口转出），不是宿主公共 API；decide 已是公开账本门面方法，index 则是公开导出清单。可见性以真实返回类型与导出为准。

`runTagger` 的 catch 仅包住 `await tagger.tag(input)`；后续清洗及 vocabulary/id/version 等 getter 不在这个 catch 中。清洗的 dropped 与账本门面的 written/unchanged/refused 是不同阶段，不能把单阶段的接受数当作最终有效标签数。

2026-10-17：结果式客户端已从提案进入源码，独立 route 为 `client-diagnostics`，覆盖新工厂、结果联合、等待解析和旧包装。公共 HTTP 仍原状态/error 形状；其余共享预算/取消等仍是后续设计。


### OpenAlex 429 与响应计费（2026-10-17）

生产端为 OpenAlex HTTP status/headers，消费端为 `src/openalex.ts` 里的 `getJson`（每个客户端一份连接状态），再经外部源供服务层使用。改动入口沿 external-transport 查询，验收用 `test/openalex.test.ts` 的“429 退避”测试组。

每个响应在验正文前记录正有限的 `x-ratelimit-credits-used`，包括错误/坏正文；每次尝试前重查实例预算。429 若 `x-ratelimit-remaining` 明确为零立即返回 null；不能据此区分所有额度方案，也不推断未知错误正文。其余 429 解析 Retry-After 秒数/HTTP 日期，缺失或无效值用既有退避；等待超过 4 秒返回 null 交宿主调度，允许等待仍最多重试两次。失败保持 null，不冒充成功空结果或缓存。

这是离线验证的行为收紧，尚非当前外部服务合约全面认证。并发可越过检查、跨实例不共享预算、预先不知道下一次成本、onCredits 等宿主回调可能抛错的边界仍存在。分页/分组页长、计量单位与受控 live 回执已在 2026-10-21 核对，见[外部源约定](Provider-contract-matrix.md#openalex-现行数值)。
