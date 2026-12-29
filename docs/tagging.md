# 打标签与标签账本：模型可以换，结论有章可循

文献按标签分类、计数、画图。标签从哪来、谁说了算、说错了怎么改，是图可不可信的前提。引擎把这件事拆成三块：

| 块 | 回答什么 | 代码 |
|---|---|---|
| 打标签的模型 | 标签从哪来：接入方接自己的模型（大模型、分类器、规则都行），输出一律验形 | `src/tagging.ts` |
| 标签账本 | 多方意见怎么裁决、谁能改、改的流程；只有裁决为「有」的标签进统计 | 规则 `src/ledger.ts`，存储端口与门面 `src/ledger-store.ts` |
| 交换包 | 愿意共享的人把自己模型的结果交给托管账本的一方 | `src/tagging.ts` |

引擎只定**规则与形状**，全部是纯函数，零 IO。账号、鉴权、存储、审核界面由接入方托管（见最后一节）。

```mermaid
flowchart LR
  M["你的模型<br/>EvidenceTagger"] -->|runTagger 验形| S["建议<br/>标签 · 置信度 · 版本"]
  C["别人的模型"] -->|buildTagContribution| K["交换包"] -->|validateTagContribution| S
  S -->|submitSuggestions| L[("账本<br/>断言只追加")]
  P["人：编辑 / 贡献者"] -->|assert · requestChange · decide| L
  L -->|resolveWorkTags| W["生效结论<br/>有 · 没有 · 有争议"]
  W -->|applyWorkTags| R["记录的标签"] --> G["计数 · 共现图<br/>带图注"]
```

---

## 1. 接自己的模型

实现 `EvidenceTagger` 就行。引擎不调用任何模型厂商，模型在接入方自己的服务里跑。

```ts
import { runTagger, type EvidenceTagger } from 'scholar-meta'

const myModel: EvidenceTagger = {
  id: 'my-classifier',
  version: '2026-09',            // 进出处：换了版本，新旧结论分得开
  vocabulary: VOCABULARY,        // 受控词表；开放词表给 null
  async tag(doc) {
    const res = await classify(doc.title, doc.abstract)   // 你自己的模型
    if (!res) return null                                  // 失败回 null，不是「没有标签」
    return res.labels.map((l) => ({ tag: l.name, confidence: l.score, rationale: l.reason }))
  },
}

const run = await runTagger(myModel, { work_id: 'openalex:W2741809807', title, abstract }, { minConfidence: 0.3 })
```

`runTagger` 替任何模型把关：

| 规则 | 做法 |
|---|---|
| 标签归一 | 过 `normalizeTag`（全角、大小写、`#`、分隔符），不合法的丢掉 |
| 受控词表 | 词表外的一律丢掉：模型「发明」的标签进不了统计 |
| 置信度 | 夹到 [0, 1]；低于门槛的丢掉；没给的记 null |
| 同一标签多次 | 取置信度最高的一次 |
| 上限 | 缺省每篇 20 个 |
| 模型失败 | 抛错或回非数组 ⇒ 整次回 null |

丢掉了多少、为什么丢，都在 `dropped` 里。

**参考实现** `createVocabularyTagger`：按词表（含人维护的别名）在关键词、外部主题、标题、摘要里找整词（拉丁文按词边界，中日韩按子串）。透明、可复现，适合当基线或冷启动。

否定（0.6.6 起）：命中处紧挨着的前一个词是 non / not / no / without（「with and / or without X」除外），或后一个词是 naive / naïve，这一处不算命中（「non-pharmacological treatment」不是药物治疗）；同一段里还有没被否定的命中就照常算，更远的否定不认。「free」不当否定。

写词条时注意：匹配前一律小写，全大写的缩写别名会撞上普通词（如一氧化氮的「NO」会命中「No difference between …」）。

匹配规则（0.6.3 起）：正文与词条（标签与别名）过同一个「匹配用归一」，它与标签键的归一（`normalizeTag`）是两回事——

- 折叠规则与标签键相同：全角转半角、小写、连字符 / 下划线 / 空白折成一个空格；
- 先做 NFKC（全角标点折成半角）；换行、制表符、句读、括号、引号与斜杠 `/` 都当分隔：正文里的「attention-deficit/hyperactivity disorder」对得上词条「attention deficit hyperactivity disorder」，「ADHD/ASD」里找得到「adhd」；词条里写 `a/b` 与 `a b` 等价；
- 正文**不受标签的 100 字符上限限制**：长标题、整段摘要都参与匹配（只有一个 20 万字符的保护上限，超了截断、不丢弃）；
- 输出的 `tag` 是词条原文，标签键仍由 `runTagger` 按 `normalizeTag` 归一——匹配用的形式不进标签键。

0.6.3 之前正文是拿标签归一去归一的：归一后超过 100 个字符的正文整个不参与匹配（长标题、几乎所有摘要），`/` 也不当分隔。升级后同一批文献会多打出一些标签（尤其是摘要里的命中，置信度 0.5）；
按版本区分新旧结论的做法照旧——换引擎版本时把打标签器的 `version` 一起换。

| 命中的字段 | 置信度 |
|---|---|
| 关键词 | 0.9 |
| 外部主题 | 0.8 |
| 标题 | 0.7 |
| 摘要 | 0.5 |

---

## 2. 账本：谁说了算

账本里存的是**断言**：谁（人或模型、哪一级）在什么时候说这篇论文「有」或「没有」某个标签。断言只追加，不改不删；改主意就是一条新断言。

`resolveWorkTags` 对每个标签独立裁决：

1. 每个断言者只算**最新**一次立场；
2. 模型的最新立场低于置信门槛 ⇒ 它在这个标签上没有立场（不回退到它更早的结论）；
3. 从最高信任层级往下找，**第一个有人表态的层级说了算**；
4. 这一级有经审核通过的立场（修改申请通过后写入的）⇒ 最近的那条说了算；
5. 否则这一级意见一致 ⇒ 「有」或「没有」；不一致 ⇒ **有争议**。

不投票、不取多数：十个模型一致也压不过一个人，分歧本身就是需要人看的信号。**只有「有」进统计**，有争议的先不计入，图注写明。

| 断言（按时间） | 结论 |
|---|---|
| 模型 A 说有（0.9） | 有（模型决定） |
| ＋ 贡献者说没有 | 没有（贡献者决定） |
| ＋ 编辑甲说有、编辑乙说没有 | 有争议（编辑这一级） |
| ＋ 有人申请去掉，编辑丙审核通过 | 没有（编辑这一级，经审核） |
| ＋ 维护者说有 | 有（维护者决定） |

## 3. 写入闸

`checkAssertion` 决定一条断言能不能直接写：

| 来的断言 | 现行结论 | 结果 |
|---|---|---|
| 层级更高 | 任何 | 直接写 |
| 同级 | 没经审核的 | 直接写（意见不一就成为争议） |
| 同级，附和 | 经审核的 | 直接写 |
| 同级，与之相反 | 经审核的 | 拒绝：`needs_change_request`（再提一次申请，由别人审） |
| 层级更低，附和现行结论 | 有 / 没有 | 直接写（留作支持） |
| 层级更低，与现行结论相反 | 有 / 没有 | 拒绝：`needs_change_request` |
| 层级更低 | 有争议 | 拒绝：`needs_change_request` |

与自己现有立场相同的断言不重复写（`unchanged`）。`unchanged` 只说明立场已在档，不代表现行结论与它一致；结论以 `workTags` 为准。

## 4. 修改申请

```mermaid
stateDiagram-v2
  [*] --> open: requestChange（只有人）
  open --> accepted: decide accept
  open --> rejected: decide reject
  open --> withdrawn: withdraw（只有申请人）
  accepted --> [*]
  rejected --> [*]
  withdrawn --> [*]
```

| 规则 | 拒绝码 |
|---|---|
| 只有人能申请与审核，模型不行 | `not_a_person` |
| 要有至少一处改动和一段理由 | `empty_request` |
| 论文 id 要认得出 | `invalid_work` |
| 不能审自己的申请 | `self_review` |
| 审核人层级 ≥ 审核门槛（设置 `ledger.reviewTier`），且 ≥ 所涉标签现行结论的层级 | `insufficient_tier` |
| 只处理 open 的申请 | `not_open` |

通过 ⇒ 以审核人的名义为每处改动写一条断言，带上申请 id；驳回不写断言。两种都记下审核人、时间与说明。

**通过即生效**：经审核的立场在它那一级说了算，同级的旧立场（包括原决定人的）不再构成争议；同一级后来又通过的申请覆盖前一个。
经审核的结论，同级不能直接改（写入闸拒绝，要再提一次申请），更高一级可以直接改。
各级内部没经审核的分歧（包括最高一级），可以由当事人改主意来解，也可以提申请、由另一个人审核通过来定。
`presentWorkTags` 给经审核的结论标 `reviewed`，文案写「没有（经编辑审核）」。

## 5. 信任层级：优待自己人

缺省次序是 维护者 > 编辑 > 贡献者 > 模型。**谁是哪一级由接入方在鉴权时决定**，引擎只认传进来的 `actor`：

- 自家编辑放在 editor 或 maintainer，社区贡献者放在 contributor，模型永远在最低一级；
- 次序本身也可以改（`tierOrder`），比如让自家编辑排在社区维护者之上。

| 设置项 | 缺省 | 作用 |
|---|---|---|
| `ledger.modelMinConfidence` | 50（%） | 模型断言的置信门槛 |
| `ledger.reviewTier` | editor | 审核修改申请的最低层级 |
| `ledger.apply` | merge | 结论怎么用到统计上（见第 7 节） |

```ts
import { createLiveSettings, createTagLedger, ledgerPolicyFromSettings } from 'scholar-meta'

const live = createLiveSettings(() => db.pluginSettings.get('scholar-meta'))
const ledger = createTagLedger({
  store: myLedgerStore,                                           // 见第 8 节
  policy: () => ledgerPolicyFromSettings(live.peek().values),     // 后台改了就生效
})
```

## 6. 交换包：愿意共享的人

贡献者在自己的机器上跑自己的模型，把结果打成一个包交上来：

```ts
import { buildTagContribution } from 'scholar-meta'
const pkg = buildTagContribution(myModel, results)   // results: [{ work_id, suggestions }]
```

收包的一方把它当**不可信输入**：

```ts
import { validateTagContribution, presentContributionIssues } from 'scholar-meta'

const v = validateTagContribution(await req.json(), { vocabulary: VOCABULARY, minConfidence: 0.3 })
for (const item of v.items) {
  await ledger.submitSuggestions(item.work_id, item.suggestions, {
    id: `${account.id}/${v.tagger!.id}`,   // 加上贡献者前缀：两个人的同名模型不会被当成同一个断言者
    version: v.tagger!.version,
  })
}
return Response.json({ accepted: v.items.length, issues: presentContributionIssues(v.issues, { locale: 'zh' }) })
```

- 包里**没有层级、没有人的身份**：层级由收包方按鉴权给，包里自称什么一律不信；
- 用**收包方自己的词表**；每包缺省最多 500 篇、每篇 20 个标签；
- 从不抛错：整包不成形、坏的论文 id、重复的论文、没有可收的标签，都逐条报出。

## 7. 结论用到统计上

`applyWorkTags` 在计数与画图之前改记录的标签：

| 模式 | 做法 |
|---|---|
| `merge`（缺省） | 作者原本的标签，去掉账本判「没有」或「有争议」的，加上判「有」的；账本没说的照旧 |
| `ledger_only` | 只用账本判「有」的 |
| `off` | 不用账本 |

记录按 id 找结论，也按 `doi:<doi>` 找。计入的标签里有模型决定的 ⇒ 图注 `model_decided_tags`；有争议的没计入 ⇒ `disputed_tags_excluded`。

服务直接接：`createEvidenceService({ onsite, workTags: ledger })`。标签计数与共现图就按裁决后的标签算，图注自动带上；账本取不到时这次回 `unavailable`，不拿没裁决过的标签凑数。

注意：接了账本以后，`OnsiteArticleSource.listArticles({ tagKeys })` 也要把账本判「有」的标签算进查询，否则只靠账本加上这个标签的文章查不出来。多返回的无妨，服务会再筛一遍。

## 8. 接入方要托管什么

| 东西 | 做法 |
|---|---|
| 存储 | 实现 `TagLedgerStore`：一张断言表（只追加）＋ 一张申请表。建议按 `work_id` 建索引，实现 `listByWorks` 批量取 |
| 鉴权 | 在调用账本之前把登录用户映射成 `actor`（`kind` · `id` · `tier`）。`id` 用内部账号 id，别放邮箱 |
| 写口 | 断言、提申请、审核、撤回、收交换包，全都要鉴权；读者的公开读口不碰账本 |
| 并发 | 同一篇论文的写入串行（或者在存储层加乐观锁）：写入闸是按写之前的结论判的 |
| 大站 | 每次写账本后，把 `workTags(workId)` 的结果物化成一张表；服务的 `workTags` 端口读表，不必每次从断言日志重算 |
| 审计 | 断言与申请都不删；模型断言带 `model_version`，申请带理由与审核说明 |

## 9. 公开社区的比例裁决（0.6.0）

宿主自己的账本里，编辑与贡献者都是认识的人：同级一致就生效、分歧就争议，够用。公开的标注平台（任何 GitHub 账号都能来）不一样——
贡献者层人数不定、互不认识，于是这一层改按**比例**裁决，其余层级规则照旧：

```ts
import { assessQuorum, resolveWorkTags, DEFAULT_QUORUM_RULE } from 'scholar-meta'
const tags = resolveWorkTags(assertions, { ...DEFAULT_LEDGER_POLICY, quorum: DEFAULT_QUORUM_RULE })
```

| 规则 | 做法 |
|---|---|
| 只在一层启用 | `quorum.tier`（缺省 contributor）；编辑 / 维护者层仍按「一致 / 分歧」 |
| 支持比例 | k / n 的 Wilson 区间（两侧 `confidence`，缺省 0.8；下界 > 门槛等价于单侧 90%）整体高于门槛 0.5 ⇒ accepted；整体低于 ⇒ rejected；跨门槛且两边都有人 ⇒ disputed；其余 ⇒ pending |
| 最少人数 | `min_independent`（缺省 2）：一个人说有只是 pending |
| 挑战规则 | 反对人数少于 `min_disputers`（缺省 2）时反对票**不入 n**，只标 `challenged`——一个新账号不能把 2:0 的 accepted 打成 disputed |
| pending | **不是账本立场**：`resolveWorkTags` 不输出它，`resolveWorkTagsWithPending` 单列给页面与任务板 |

算例（缺省规则，z ≈ 1.2816；区间按入 n 的票算）：1:0 → [0.378, 1] pending；2:0 → [0.549, 1] accepted；1:1 → [0.378, 1] pending（反对只有 1 人，不入 n，只标 `challenged`，所以 n = 1）；4:1 → [0.709, 1] accepted（同样只算 4 张支持票）；2:2 → [0.23, 0.77] disputed；1:4 → [0.062, 0.486] rejected；7:3 → [0.497, 0.846] disputed；8:2 → [0.602, 0.914] accepted。

社区断言不只有标签：研究设计（分面）、从原文抄的一行数字（结果行）、对别人标注的认可 / 不认可。`resolveAnnotations` 对它们用同一套规则，再加三条：
**结果行是整行原子**（认可必须带整行盲复录，容差内一致才算一票；不一致自动变成不认可）；行要 accepted 还得有第二个人独立复录一致（`verification: double`）或编辑层认可；
没写原文出处的研究设计 / 数字最多到 pending。
**编辑核过的数字换不掉**：编辑提出或认可过一行之后，贡献者再提不同的数只标 `extraction_conflict`；编辑层要改，得自己提交这一行并在 `note` 写理由，维护者核过的只有维护者能改；核过的人自己收回了，才不再固定。冲突要编辑带着数字回应才解除：之后整行重抄一致，或写明理由重新提交；没解除时，合成表里这一格不汇总。两位贡献者对同一行提出不同的数 ⇒ disputed。
**没说认可哪个值的认可**，算给它发出之前、说了算的那一层里单独领先的值，当时并列就不计票；`effective_id` 指到提出内容的那条断言，不指到认可（没有支持票时为 null）。平台把裁决发成静态导出，宿主用 `readCommunityExport` + `createCommunityPorts` 装进端口（接入指南第 9 节）。
设计全文见 Wiki：[标签模型](wiki/Tagging-model.md)、[社区标注平台](wiki/Community-annotation.md)。

## 10. 标得对不对（0.6.2）

模型或某位贡献者打的标签准不准，要有人标的标准答案才能说。引擎只管算，标准答案由使用方准备：

```ts
import { scoreTagSets, scoreLabelAgreement, presentTagQuality } from 'scholar-meta'

const q = scoreTagSets(gold, predicted)     // 两边都是 [{ work_id, tags }]；标签与作品键函数里归一
presentTagQuality(q, { locale: 'zh' })      // 「精确率 70% · 召回率 63.6% · F1 66.7%（命中 7，多给 3，漏掉 4）」
scoreLabelAgreement(pairs)                  // 单选项（如研究设计）：一致率与 Cohen κ
```

规则：

- 单位是（作品, 标签键）。只评标准答案覆盖到的作品；标准答案没标的作品上，建议对不对这里不知道，不算对也不算错。
- 标准答案里某篇写了空集合，表示「这篇确实没有这些标签」，这篇上的建议都算多给的。
- 分母为 0 的指标是 null：没有任何建议时精确率是算不出，不是 0。展示时写「—」。
- 微平均把全部（作品, 标签）对合在一起算，常见标签占的份量大；按标签平均的 F1 让冷门标签与常见标签同等份量，只对标准答案里出现过的标签取平均。
- κ 扣掉了碰巧一致的部分；两边都只用了同一个取值时算不出，给 null。

这些数只说明「与这份标准答案有多一致」。标准答案本身标得对不对、够不够有代表性，不在引擎能判断的范围里。

## 函数一览

| 角色 | 函数 |
|---|---|
| 模型 | `runTagger` · `createVocabularyTagger` · `normalizeWorkId` |
| 交换包 | `buildTagContribution` · `validateTagContribution` |
| 裁决与规则 | `resolveWorkTags` · `checkAssertion` · `openChangeRequest` · `decideChangeRequest` · `withdrawChangeRequest` |
| 门面与存储 | `createTagLedger` · `createMemoryTagLedgerStore` · `ledgerPolicyFromSettings` |
| 用到统计上 | `applyWorkTags` · 服务选项 `workTags` |
| 公开社区（0.6.0） | `assessQuorum` · `resolveWorkTagsWithPending` · `resolveAnnotations` · `matchReExtraction` · `reconcileRows` · `readCommunityExport` · `createCommunityPorts` · `mergeWorkTagSources` · `presentCommunityWork` |
| 质量度量（0.6.2） | `scoreTagSets` · `scoreLabelAgreement` · `presentTagQuality` · `presentLabelAgreement` |
| 视图模型 | `presentTagSuggestions` · `presentWorkTags` · `presentChangeRequests` · `presentContributionIssues` |
