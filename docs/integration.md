# 接入指南：把引擎接进一个内容平台

目标：宿主（任何一个有「学术文章 + 标签」的站点）写**三个小适配**、挂**一个路由**，就能给每个标签页、每个主题页出研究图谱。
引擎不认识宿主的数据库、缓存、鉴权与前端框架；下面的例子用 Next.js（App Router），换成别的框架只是换挂载方式。

## 0. 安装

四种方式任选：

- **release 安装包**（推荐）：每个 GitHub release 都挂着编译好的包，
  `pnpm add https://github.com/sairaisaika/scholar-meta-visulization/releases/download/v<版本>/scholar-meta-<版本>.tgz`（npm、yarn 同样用这个链接）。
  装到的是五个入口的 ESM + CJS + 类型声明，不需要 `transpilePackages`；锁文件记下链接与完整性哈希。
- **git 依赖**：`pnpm add github:sairaisaika/scholar-meta-visulization#<tag 或 commit>`。从 git 装到的是 TypeScript 源码，
  Next.js 要在 `next.config` 里加 `transpilePackages: ['scholar-meta']`；Vite、esbuild、React Native（Metro）原生能编译依赖里的 TS。
- **拷贝源码**：把某个 tag 的 `src/` 连同子目录原样拷进宿主仓编译，只拷一层会编译不过（`src/` 零运行时依赖、不引 `node:*`，见 `pnpm typecheck:src`）；记下 tag / commit 与逐文件哈希。
- **拷贝契约**：只想要类型时，把 `src/types.ts` 整份拷进宿主仓（它零导入），在宿主 CI 里比对它与本仓逐字节相同，并核对 `EVIDENCE_CONTRACT_VERSION`。

所有浏览器能用的东西（主入口、`/client`）不依赖 `URL`、`URLSearchParams`，没有 `Intl` 时自动降级，React Native / Hermes 上也能跑。

## 1. 学术文章 → `OnsiteArticle`

引擎只读宿主**公开**的文章。每一行映射成下面的形状（除 `id`、`title` 外全部可选——给得越全，阶梯能诚实画到的级别越高）：

| 字段 | 含义 | 验形规则（不合规的会被清掉并回问题码） |
|---|---|---|
| `id` · `title` | 文章 id、标题 | 缺了整篇不收 |
| `tags` | 作者打的标签，原文 | 归一后去重；空的、过长的丢掉；最多 30 个 |
| `year` / `published_at` | 发表年份 / 时间 | 年份 1000 至明年 |
| `authors` | 公开署名 | 别放邮箱等联系方式 |
| `url` · `doi` | 公开地址、DOI | 只收 http(s)，端口不超过 65535，主机写域名或 IPv4（`https://[::1]/` 这种 IPv6 写法不收）；DOI 各种写法归一 |
| `study_design` | 研究设计 | 封闭词表 `EVIDENCE_STUDY_DESIGNS`（rct / cohort / cross_sectional / qualitative / systematic_review / meta_analysis …） |
| `publication_type` | 出版物形态（article / review / commentary …） | 自由文本；**不是**研究设计 |
| `claim` | 作者自报结果类型 | significant / non_significant / mixed / not_applicable；只当标注，不进合成 |
| `direction` | 效应方向 | favours / against / unclear / not_applicable；与点估计矛盾会被改为 unclear |
| `effect` | 效应量：`metric` `value` `ci_low` `ci_high` `n` `p_value` `higher_is_better` | 见 `EVIDENCE_INTAKE_ISSUES`：区间要含点估计、比值 > 0、p 在 (0, 1] …；`value` 可以不填——只有精确 p 与样本量（加上 `direction`）也收，能到信天翁图那一级 |
| `references` | 参考文献：DOI 字符串，或 `{ doi, functions?, declared_by? }`（0.5.0 起可以写明为什么引，见第 4 节） | DOI 归一去重，最多 500 条；用来连「引用」边、按引用给标签推荐主题。用途认不出的只清掉那几个（`unknown_citation_function`），参考文献照收 |
| `reviewed_at` | 审阅时间（ISO 串或 Date；0.4.0） | 认不出的不带；只有开了审阅门槛才看它，见本节最后 |
| `is_public` · `is_retracted` | | `false` / `true` 的整篇不收 |

作者保存文章时，可以顺手把问题清单回给他（引擎不改宿主的数据，只告诉作者哪里不对）：

```ts
import { presentIntakeIssues } from 'scholar-meta'
const { issues } = evidence.intake(articleRow)
return presentIntakeIssues(issues, { locale })   // [{ code, field, action, text }]
```

### 只让审阅过的文章进标签系统（审阅门槛，0.4.0）

有的站点要求文章先经过有资质的人审阅（比如至少有一条认证专家的评论），才进标签与研究图谱。引擎给的是通用的门槛，
**谁算专家、什么算审阅由接入方定**，引擎只看一个时间：

1. 接入方给每篇文章算一个 `reviewed_at`：认定「审阅过」的那一刻（比如第一条合格评论的时间）。合格的评论被删、评论人失去资格时重新算（可能变回空），并让相关缓存失效。
2. 后台把设置 `onsite.reviewGate` 设成 `reviewed_only`（缺省 `off`）。之后服务层的每个读口——标签图谱、主题图谱（含往里一层的站内标签）、站内层、共现图、
   编辑待办与绑定候选——都只算审阅过的站内文章；外部文献不受影响。只出现在没审阅文章上的标签也不会去问外部源（防滥用闸看的是计入的文章）。
3. 没审阅的文章照常发表，只是暂不计入：`EvidenceMapData.onsite_pending`、站内层与共现图的 `pending` 说还有几篇在等，
   视图模型里有现成的一句（`presentEvidenceMap(...).notices`、`presentOnsiteCounts(...).pending_text`、`presentTagGraph(...).caption`）。
4. 作者保存文章时，门槛开着、文章还没审阅，`evidence.intake(row)` 多一条 `awaiting_review`（只做标记），可以原样回给作者。

不用服务门面的接入方：要么在自己的查询里只取审阅过的文章，要么把 `reviewed_at` 映射到记录上、用 `applyReviewGate(records)` 过一遍（回 `{ records, pending }`）。

## 2. 三个端口

```ts
// lib/evidence.server.ts
import 'server-only'
import { createEvidenceService } from 'scholar-meta/service'
import { createOpenAlexSource } from 'scholar-meta/openalex'

export const evidence = createEvidenceService({
  // ① 站内公开文章：按归一后的标签键查（建议在文章标签表里存一列 tag_key，写入时用 scholar-meta 的 normalizeTag 算好）
  onsite: {
    listArticles: ({ tagKeys }) => db.publicArticles({ tagKeys }),   // 没给 tagKeys = 全部公开文章（全站标签图用，可自行封顶）
  },
  // ② 编辑确认的绑定（一张小表，见下）
  bindings: {
    get: (tagKey) => db.tagBindings.findByKey(tagKey),
    listByTopic: (topicId) => db.tagBindings.findByTopic(topicId),
    put: (binding) => db.tagBindings.upsert(binding),
  },
  // ③ 缓存（KV / Redis / 数据库表都行；值是可 JSON 序列化的对象）。没有这一条时 get 回 undefined 或 null 都算未命中
  cache: {
    get: (key) => kv.get(key),
    set: (key, value, ttlSeconds) => kv.set(key, value, { ex: ttlSeconds }),
    delete: (key) => kv.del(key),
  },
  // ④ 标签账本（可选；见 docs/tagging.md）：给了就按裁决后的标签计数、画共现图
  workTags: ledger,
  // ⑤ 证据确定性评级（可选；见第 5 节）：编辑或外部综述按结局评好的 GRADE 等级
  certainty: { forScope: (scope) => db.evidenceCertainty.find(scope) },
  // 外部文献源（可选；不配就只有站内层）
  external: createOpenAlexSource({
    apiKey: () => process.env.OPENALEX_API_KEY,   // 只进 Authorization 头，永不进 URL 与日志
    dailyCreditBudget: 5000,                      // 必设：见第 7 节
  }),
  onsiteLabel: '<站名>',          // 脚注里的来源名
  onsiteLicense: 'CC BY 4.0',     // 站内文章的许可
  machineBinding: 'first_hit',    // 或 'exact_only' / 'off'，见 docs/tags.md 原则三
})
```

绑定表（PostgreSQL 示意）：

```sql
create table evidence_tag_bindings (
  tag_key    text primary key,          -- normalizeTag(tag)
  topic_id   text,                      -- 'openalex:T10537'；null = 编辑否决
  topic_name text,
  kind       text not null check (kind in ('curated', 'rejected', 'machine')),
  confidence text,
  bound_at   timestamptz not null,
  bound_by   text,                      -- 编辑的内部标识，不放个人信息
  note       text
);
create index on evidence_tag_bindings (topic_id);
```

标签账本（可选，PostgreSQL 示意；`ledger = createTagLedger({ store, policy })`，规则见 [tagging.md](tagging.md)）：

```sql
create table evidence_tag_assertions (          -- 只追加，不改不删
  id            text primary key,
  work_id       text not null,                  -- normalizeWorkId(...)：openalex:W… / doi:… / onsite:…
  tag_key       text not null,
  tag_label     text not null,
  op            text not null check (op in ('add', 'remove')),
  actor_kind    text not null check (actor_kind in ('person', 'model')),
  actor_id      text not null,                  -- 假名化的账号 id（见第 7 节），或 <账号>/<模型 id>
  actor_tier    text not null,
  model_version text,
  confidence    real,
  at            timestamptz not null,
  note          text,
  request_id    text
);
create index on evidence_tag_assertions (work_id);

create table evidence_tag_change_requests (
  id text primary key, work_id text not null, changes jsonb not null, by jsonb not null, reason text not null,
  status text not null, created_at timestamptz not null, decided_at timestamptz, decided_by jsonb, decision_note text
);
create index on evidence_tag_change_requests (status, work_id);
```

## 3. 读口：挂一个路由

```ts
// app/api/evidence/[...path]/route.ts
import { createEvidenceHandler } from 'scholar-meta/http'
import { evidence } from '@/lib/evidence.server'

export const GET = createEvidenceHandler(evidence, { basePath: '/api/evidence' })
export const HEAD = GET
```

| 读口 | 返回 |
|---|---|
| `GET /api/evidence/map?tag=ADHD` | `EvidenceMapData`（标签级） |
| `GET /api/evidence/map?level=topic&id=T10537` | `EvidenceMapData`（缩放） |
| `GET /api/evidence/counts?level=topic&id=T10537&scope=primary_topic` | `EvidenceCountsData` |
| `GET /api/evidence/tags/counts?tag=ADHD` | `EvidenceOnsiteCounts` |
| `GET /api/evidence/tags/graph?focus=ADHD&min_support=2` | `EvidenceTagGraph` |

状态码：400 参数不合法 · 404 节点不存在 · 501 端口没配 · 503 这次没取到（带 `Retry-After`，读者看到「暂时取不到」，**不是**「没有研究」）。
「404 节点不存在」有三个来源：路径不认识或读口被设置关掉、`allowNode` 不放行、外部源明确回答没有这个节点。最后一种要外部源分得出「没有」与「没问成」：随包的 OpenAlex 适配器分得出（对方回 404 就是没有；引擎在进程里记十分钟，其间同一个编号不再出网，这个时长是固定的，不跟任何缓存设置走）；自己实现的外部源要实现可选的 `nodeLookup` 才分得出，没实现时不存在的节点与没问成一样回 503。
随包的适配器只看状态码，不看响应体：`baseUrl` 配错了，或者中间的网关、反向代理自己回了 404，也会被当成「没有这个节点」——读者看到 404 而不是 503，这个进程十分钟内不再为这个编号出网，十分钟后会再问、自己恢复。自己架代理转发外部索引的，要保证代理出错时回的不是 404（回 502 / 503 即可）。
成功响应与读者无关，缺省 `Cache-Control: public, max-age=300, stale-while-revalidate=86400`，可以走 CDN。
例外：图谱读口的成功响应里带着「这次没取到」的部分时，一律 `Cache-Control: no-store`（自己传了 `cacheControl` 也一样）——外部那一层没问成（`external_match: 'unavailable'`）、同级没取全（`siblings_partial: true`，只取回一部分或因读取失败一个都没取回）、往里一层没取到或没取全（`children: null`、`children_partial: true`）、确定性评级没取到（`certainty: null`）。这样「没问成」不会被 CDN 或浏览器留给下一位读者。问到了、确实没有的（`no_match`、空数组）与防滥用闸挡下的（`not_queried`）是确定的结果，照常可缓存；标签对应的主题被外部源明确回答「没有」时（比如绑定指着的主题后来被对方撤掉了）也算这一种，标成 `no_match`，不为它取示例。

自己写图谱页面的，`external_match: 'no_match'` 有两种来历，要分开说：`binding` 不为空、`binding.kind` 不是 `rejected`、`binding.topic_id` 有值 ⇒ 这个标签绑着一个主题，但外部索引里查不到它了，等编辑改绑；
其余（没有绑定，或编辑判了没有对应的主题）⇒ 外部索引里没有与这个标签对应的主题。`presentEvidenceMap` 与 `presentBinding` 已经这样分。
代价要知道：外部源出事期间，接了外部源的图谱响应都不带公共缓存头，CDN 挡不住，读者的每个请求都会到源站。为了不让这些请求再逐个打到正在出事的外部源，服务层对「刚刚没问成」的请求退避 30 秒：同一个标签或节点在这 30 秒里不再出网，直接照「这次没取到」回，过后再问。这是不去问，不是把「没问成」存成结果——只记在进程里，不进宿主缓存；每个进程各记各的，所以多实例部署时每个实例每 30 秒每个键最多问一次。没接外部源的站点不受影响。没取全的（同级、往里一层）同样只在进程里记这 30 秒：其间照用手上这份，过后再去取，从不写进宿主缓存。每个进程最多记 500 个键，超出的先忘掉最久没用的。
这个缺省只在读口不读读者身份时成立：接入方若让响应按读者或按权限有所不同（个性化的内容、只给部分人看的数据），就不能再用公共缓存，要在 `createEvidenceHandler(service, { cacheControl })` 里换成自己的头（例如 `private, no-store`）。

## 4. 页面：拿数据、交给视图模型、画

服务端组件里直接调服务（不经 HTTP）：

```tsx
// app/tags/[tag]/evidence.tsx（服务端组件）
import { presentEvidenceMap } from 'scholar-meta'
import { evidence } from '@/lib/evidence.server'

export async function TagEvidence({ tag, locale }: { tag: string; locale: string }) {
  const r = await evidence.getTagMap(tag)
  if (!r.ok) return <p>{r.error === 'unavailable' ? '暂时取不到，稍后再试' : null}</p>
  const v = presentEvidenceMap(r.data, { locale })
  return (
    <section>
      <h2>{v.title}</h2>
      {v.binding && <p>{v.binding.text}</p>}
      {v.notices.map((n) => <p key={n} role="note">{n}</p>)}
      <p>{v.view.title}</p>
      {v.view.why_not_higher && <p>{v.view.why_not_higher}</p>}
      <ul>{v.caveats.map((c) => <li key={c.key}>{c.text}</li>)}</ul>
      <footer>{v.footnotes.map((f) => <small key={f}>{f}</small>)}</footer>
    </section>
  )
}
```

**图种菜单的入参从哪拿。** 研究图谱（`getTagMap`）的数据里没有图种可用性；它在站内计数（`getTagCounts`，读口是 `/tags/counts`）
与外部计数（`getCounts`，读口是 `/counts`）的 `availability` 上，而且是**按维度分的对象**，要先取某一维再交给 `presentChartMenu`：

```ts
import { presentChartMenu } from 'scholar-meta'

const counts = await evidence.getTagCounts(tag)
if (counts.ok) {
  // availability 的键是维度：publication_year、publication_type、study_type、tag、self_reported_claim
  const menu = presentChartMenu(counts.data.availability.study_type, { locale })
  // menu 的每一项：{ kind, label, available, blocker, reason }——画不了的不藏，灰着并写明差什么
  console.log(menu.filter((item) => item.available).map((item) => item.label))
}
```

把整个 `availability` 对象直接传进去是错的：TypeScript 会在编译时拦住，不做类型检查的工程运行时会抛 `TypeError`。

**只用站内层**（不经门面，自己取记录、自己挂路由）：`countOnsiteLayer(records, { scope, dimensions, sampleGates })`。
`dimensions` 只下发要的几维格子（`availability` 仍覆盖全部站内维度）；`sampleGates` 是宿主自己的产品样本门——
某一维有值的篇数（`onsiteValueCount`）不到 N，这一维除主题图与清单外先不画，格子上回显 `sample_gate: { min, n, ok }`。
引擎的比例门槛（读占比的图至少 30 篇，`MIN_ONSITE_FOR_SHARE_CHARTS`）是方法学门槛，照常叠加，不做成设置。

客户端组件用类型化客户端（只打宿主自己的读口）：

```tsx
'use client'
import { useEffect, useState } from 'react'
import { createEvidenceClient } from 'scholar-meta/client'
import { presentTagGraph } from 'scholar-meta'
import type { TagGraphView } from 'scholar-meta'

const client = createEvidenceClient()          // 缺省 baseUrl '/api/evidence'

export function TagGraph({ tag, locale }: { tag: string; locale: string }) {
  const [view, setView] = useState<TagGraphView | 'failed' | null>(null)
  useEffect(() => {
    let live = true
    client.getTagGraph({ focus: tag }).then((g) => { if (live) setView(g ? presentTagGraph(g, { locale }) : 'failed') })
    return () => { live = false }
  }, [tag, locale])
  if (view === 'failed') return <p>暂时取不到，稍后再试</p>   // 失败 ≠ 没有数据：别画空图
  if (!view) return null
  // nodes[i].size ∈ (0,1]（面积 ∝ 篇数）；edges[i].strength 给布局、width 给线宽；caption 与 caveats 印在图下
  return <YourForceGraph nodes={view.nodes} edges={view.edges} caption={[...view.caption, ...view.caveats.map((c) => c.text)]} />
}
```

### 下钻：从大类一路点到文章（0.4.0）

`getNodeMap(level, id)` 带上往里一层（`children`）：大类 → 领域 → 子领域 → 主题，主题再往里是编辑绑到它的站内标签。读者一路点进去，到最里一层看文章：

```ts
import { presentNodeChildren, presentWorks, presentRecordFacets } from 'scholar-meta'

const r = await evidence.getNodeMap('subfield', '2738')        // 浏览器里：client.getNodeMap('subfield', '2738')
if (r.ok) {
  const children = presentNodeChildren(r.data, { locale })      // 往里一层：每行 id · label · count_text · size（相对长度，不是占比）
  const works = presentWorks(r.data, { locale })                // 作品：期刊、能不能免费读（read_url）、别的主题、在这批里引用了谁
  const facets = presentRecordFacets(r.data, { locale })        // 这批作品还挂着哪些主题、站内标签、发在哪些期刊（只在这批里数）
}
```

- 点子节点：外部树上的行用 `getNodeMap(row.level, row.external_id)`，站内标签的行用 `getTagMap(row.external_id)`；作品的 `other_topics[i].id`（`openalex:T…`）同样能点进去。
- `onsite_only` ＝ 没有外部文献库的示例，**不等于没有社区记录**：接了社区记录时它照样为 true。要分辨，数 `records` 里 `source` 为 `community` 的条数，或用 `presentEvidenceMap` 给的 `community_count`。
  两种图谱有一处细差：标签图谱一条外部示例都没取到就为 true（按去重前算：取到了、但都与站内或社区记录是同一篇时仍为 false）；节点图谱只在外部示例没取来时为 true，取来了、恰好一条都没有时为 false。
- `children: null` ＝ 这次没取到（`notice` 有一句）；`[]` ＝ 往里没有；`children_partial` ＝ 只列了一部分。同级没取全时 `siblings_partial` 为 true（`siblings` 为空也可能是读失败，不等于没有同级），`presentEvidenceMap` 的 `notices` 里有一句。一篇作品可以同时挂在几个子节点下，所以只给相对长度，不给占比。
- 引用：同一批里谁引用了谁（`map.edges` 里 `kind: 'cites'`），站内文章申报的参考文献与外部作品自带的引用都算；只连同一批里的，不把整串参考文献带给浏览器。
- 免费读：`read_url` 是开放获取的最佳版本（外部源给的），为空**不等于**读不到；`venue_text` 里的「全刊开放获取」说的是整本期刊。
- 成本：往里一层上级三级各 1 credit（同父超过 200 个时每多一页再 1），缓存同缩放包；主题往里的站内标签不出网。示例作品多取了几列，仍是 1 credit。
- 「这个节点的论文都发在哪些期刊」的全量分布暂不提供：外部源的分组只回前 200 个来源，按引擎的分母规则会算错；`presentRecordFacets` 的期刊一栏只在示例里数，并如实写明。

### 引用为什么引、一篇文章的位置（0.5.0）

「有一条线」对普通读者没有意义；他们想知道的是**这条引用推进了什么**——拿去用了它的方法？在它的基础上往前走？得到了一致或不一致的结果？
引擎**只转述申报过的用途**，不从标题、摘要或引用位置猜；没申报的明说没申报。

1. **申报**：作者在参考文献里写明用途（编辑也可以补；接了引用意图分类器的，标 `machine`，读者看得到是机器判的）。
   ```ts
   references: [
     { doi: '10.1234/abcd', functions: ['uses_method', 'confirms'] },              // declared_by 缺省 author
     { doi: '10.5678/efgh', functions: ['cito:extends'], declared_by: 'editor' },  // CiTO 名称也认
     '10.9999/plain',                                                             // 只有 DOI ＝ 没说明为什么引
   ]
   ```
   用途取 `EVIDENCE_CITATION_FUNCTIONS`：background · uses_method · uses_data · extends · replicates · confirms · disputes · reviews，
   是 CiTO（Peroni & Shotton 2012，*J Web Semant* 17:33–43，doi:10.1016/j.websem.2012.08.001）里最常用的几项的简化。
   也认对应的 CiTO 名称（带不带 `cito:` 前缀、完整 IRI 都行）：obtainsBackgroundFrom / citesForInformation / citesAsRelated → background；
   usesMethodIn → uses_method；usesDataFrom / citesAsDataSource → uses_data；supports → confirms；refutes / disagreesWith → disputes；
   extends、confirms、disputes、reviews 同名。别的 CiTO 名称（critiques、qualifies 之类意思不落在这八档里的）不收。
2. **下发**：服务层把用途带到 `map.edges` 里那条 `cites` 边上（`purpose: { functions, declared_by }`）。外部源给的引用列表没有用途，边上也就没有。
   不用服务门面的接入方：`intakeArticles(...)` 的 `purposes` 交给 `buildRecordEdges(records, references, { purposes })`。
3. **展示**：
   ```ts
   import { presentCitations, presentArticleContext } from 'scholar-meta'
   const c = presentCitations(map, { locale })               // 每条一句「《A》引用《B》：用了它的方法或工具（作者标注）」+ 这批里用到的用途的图例与白话
   const card = presentArticleContext(map, recordId, { locale })
   // card.kind_text / kind_hint：它是什么研究、这种研究能回答什么（站内申报的研究设计优先，其次出版物形态）
   // card.advances_text：「这里引用它的 3 篇里：2 篇在它的基础上往前推进、1 篇结果与它不一致或对它提出质疑。」
   // card.cited_by / cites：每条带用途短名、谁标的；card.legend：用到的用途各推进了什么；card.notes：没说明的几条、机器判读的几条、只看这一批、被引次数的意思
   ```
   作品清单（`presentWorks`）每行也多了 `kind_label` / `kind_text` / `kind_hint`，列表里就能看出是综述、预印本还是随机对照试验。
- 用途只靠文字区分，不要只用颜色（色觉友好）；「结果不一致」不是「错了」，词典里的白话已经这么说，别改成红色警告。
- 卡片只看同一次下发里的作品与引用：这批以外的引用不算（`notes` 里有一句）。被引次数排名只在这批外部作品里排，并说明它衡量的是关注度、随时间累积。

视图模型里已经算好了：百分比（只用声明的分母）、Wilson 区间、`reliability`（分母 < 30 时 `share` 为 null，只画计数）、
`sum_exceeds_denominator`（为 true 时禁止饼图与 100% 堆叠）、`provisional`（画虚线）、图注与出处。组件只管排版。

更多语言：照 `EvidenceMessageCatalog` 写一份词典（类型会逼你写全），传 `{ messages }` 给任何 `present*` 函数。
自己写界面文案时也一样：按契约的联合类型定型（`satisfies Record<EvidenceChartBlocker, string>`，别用 `as Record<string, string>`），
测试遍历契约的运行时数组（`EVIDENCE_CHART_BLOCKERS` 等）。契约只做加法，上游加了成员，tsc 当场指出哪句没写，界面不会印出 `undefined`。

## 5. 偏倚风险与证据确定性（可选）

引擎**不评**这两样：评偏倚风险要读全文、按工具逐个领域判断，评证据确定性要看整组研究、按结局判断，都要有资质的人来做。
接入方把评好的结果传进来，引擎核形状、如实转述（带上是谁评的），只在两处用它：

- **图上逐项标出**：森林图每一行旁边一格，颜色按 `presentRiskOfBias(...).band`，文字永远是工具自己的判断；没评过的标「未评估」，**不当成低风险**；
- **汇总时另给一个敏感性分析**：参与汇总的研究里有偏倚风险高的（RoB 2「高」、ROBINS-I「严重」「极严重」、其他工具「高」），
  `poolEvidence` 去掉它们再判、再算一遍，放在 `pooling.sensitivity`；主分析不变（Cochrane Handbook v6.5 §10.14）。剩下的不到 5 项就只给理由、不给数。

**偏倚风险**跟着文章走（`OnsiteArticle.risk_of_bias`），由编辑或外部系统综述评，**不让作者自评**：

```ts
{ id, title, /* … */ risk_of_bias: { tool: 'rob2', overall: 'some_concerns', source: '<谁评的>' } }
```

| 工具 | `tool` | `overall` 的档位 |
|---|---|---|
| RoB 2（随机试验） | `rob2` | `low` · `some_concerns` · `high` |
| ROBINS-I（干预的非随机研究） | `robins_i` | `low` · `moderate` · `serious` · `critical` · `no_information` |
| 其他工具 | `other` | `low` · `some_concerns` · `high` · `unclear` |

`source` 必填。工具认不出、档位对不上、没写来源都整条不收，并在入库问题里说明（`unknown_rob_tool` / `rob_judgement_invalid` / `rob_source_missing`）。

**证据确定性**（GRADE）按结局评，不跟着文章走：存在接入方自己的表里，经 `CertaintySource` 按范围交给服务
（标签级 `{ level: 'tag', id: 标签键 }`，主题级 `{ level: 'topic', id: 'openalex:T…' }`）。回 `[]` ＝ 没有评级；回 `null` 或抛错 ＝ 这次没取到（页面会说「没取到」，不说「没有」）。

```sql
create table evidence_certainty (
  scope_level    text not null,       -- 'tag' / 'topic' / 'subfield' / …
  scope_id       text not null,       -- 标签键，或 '<source>:<external_id>'
  level          text not null check (level in ('high', 'moderate', 'low', 'very_low')),
  outcome        text not null,       -- 评的是哪个结局
  source         text not null,       -- 谁评的
  url            text,                -- 出处（只收 http / https）
  rated_down_for text[],              -- risk_of_bias / inconsistency / indirectness / imprecision / publication_bias
  rated_up_for   text[]               -- large_effect / dose_response / plausible_confounding
);
create index on evidence_certainty (scope_level, scope_id);
```

页面上：`presentEvidenceMap(map)` 的 `risk_of_bias`（概况一句话）、`certainty`（每条评级：GRADE 符号、等级、结局、谁评的、升降级理由、这一档的标准含义）、
`view.sensitivity_text`（敏感性那一句）。不用服务层的接入方：`checkRiskOfBias` / `checkCertainty` 验形，再交给 `presentRiskOfBias` / `presentCertainty`。

## 6. 编辑后台（要鉴权）

候选、待办队列与绑定**不在**公开读口里，宿主在自己的后台路由里调。编辑的日常流程：
`bindingQueue()` 看哪些标签还没有结论（按文章数排）→ `suggestBindings(tag)` 看按名字与按引用的证据 → `curate(...)` 确认或否决。

```ts
// app/admin/api/evidence/bindings/route.ts
import { presentBindingSuggestions } from 'scholar-meta'
import { evidence } from '@/lib/evidence.server'

export async function GET(req: Request) {
  await requireEditor(req)
  const tag = new URL(req.url).searchParams.get('tag') ?? ''
  const r = await evidence.suggestBindings(tag)              // 按名字 + 按引用两路证据
  return Response.json(r.ok ? presentBindingSuggestions(r.data, { locale: 'zh' }) : r)
}
export async function POST(req: Request) {
  const editor = await requireEditor(req)
  const { tag, topic_id, note } = await req.json()            // topic_id: null ＝ 否决
  return Response.json(await evidence.curate({ tag, topic_id, by: editor.id, note }))
}
```

标签账本的写口（断言、提申请、审核、撤回、收交换包）同样只在后台路由里、要鉴权：先把登录用户映射成 `actor`（`kind` · `id` · `tier`），
再调 `ledger.assert` / `requestChange` / `decide` / `withdraw`；拒绝码用 `getMessages(locale).ledgerRefusal[code]` 出人话。流程与规则见 [tagging.md](tagging.md)。

### 后台插件页（设置与同步）

设置值存在接入方自己的库里，入口吃整包：给了的键压过代码里的选项，认不出的键（来自更新的版本）忽略、不报错。

```ts
import { createLiveSettings } from 'scholar-meta'
import { createOpenAlexClient } from 'scholar-meta/openalex'

export const pluginSettings = createLiveSettings(() => db.pluginSettings.get('scholar-meta'))   // 读库函数；带短缓存
export const evidence = createEvidenceService({ /* …端口… */ settings: pluginSettings })
export const openalex = createOpenAlexClient({ apiKey: () => process.env.OPENALEX_API_KEY }, pluginSettings)
// 后台保存设置后调 pluginSettings.refresh()，不用等缓存过期
```

- 设置页：`presentSettingsForm(values, issues, { locale })`，按注册表自动出分组、单位、生效方式；新版本加的设置项自动出现。
- 同步：仓根的 `scholar-meta.manifest.json` 与代码随同一个提交到；同步任务取来后用 `diffPluginManifests(已装, 候选)` 给管理员看差别。
- 密钥：清单的 `secrets` 只说要哪个、建议的环境变量名、交给哪个入口；值只放在服务器的环境变量里，后台只显示配没配。

## 7. 额度、隐私与滥用

- **只在服务端调外部源**：读者在看某个健康话题时，浏览器直连第三方会把「谁在关心什么」连同 IP 交出去。`scholar-meta` 主入口与 `scholar-meta/client` 的依赖图里没有任何出网代码（`pnpm check:boundary` 钉着）。
- **防滥用闸**（缺省开）：只有出现在公开文章里、或编辑绑过的标签才会去问外部源；读者随手输入的字符串不会变成对第三方的查询。
- **每日预算**：计数读口一个节点冷启动约 17 credit。设 `dailyCreditBudget`（UTC 日），花完后收费请求直接回「暂时取不到」，免费请求（自动补全、按 id 取实体）照常。多实例部署用 `onCredits` 接宿主自己的共享计数，并用共享缓存（否则每个实例各花一遍）。
- **节点读口**可以再加一道 `allowNode(level, id)`（比如只放行绑定过的主题及其上级）；读口本身再配宿主的限流。
- 日志里只有路由名、错误信息与计数，不含读者标识；API key 永不进 URL、日志与出处字段。
  对外部源的请求失败时，日志的 `route` 字段只写请求的是哪一类（`/autocomplete/topics`、`/topics/:id`、`/works`），不带查询串、标签原文、节点编号与文献编号。
  错误信息来自 `fetch` 抛出的异常与宿主端口抛出的异常，引擎原样记下：自己注入的 `fetch` 或端口若把地址、查询写进异常信息，它们会出现在日志里。
- **标签账本只追加、不删**：断言里的 `actor.id` 用不可逆的假名（比如宿主自己保管盐的哈希），显示名另表另查；
  账本里不放邮箱、真名。这样账号注销时删掉对照表即可，审计链不用改写。

### 外部源的实测成本

随包的 OpenAlex 适配器每种请求花多少额度（2026-09-22 首测，2026-09-28 按当日实测更正；逐次核对响应头 `x-ratelimit-credits-used`）。
这份记录原先写在 `src/openalex.ts` 的头注里；改适配器里与计费有关的判断（哪些请求算免费、预算花完后放行什么）之前先看这里，
对方改了计费就重新量一遍并更新日期。

| 请求 | 花费 | 说明 |
|---|---|---|
| `/autocomplete/topics?q=…` | 0 credit | 标签 → 主题的解析走这条，不走 10 credit 的 search |
| `/topics/{id}` | 0 credit | 祖先链内联（subfield / field / domain 各一个对象） |
| `/subfields/{id}`、`/fields/{id}`、`/domains/{id}` | 各 1 credit | 上级三级的实体查询不免费；「实体查询 0 credit」只对主题成立 |
| 任何列表端点 | 1 credit（$0.0001） | `/topics?filter=…` 同级兄弟、`/works?filter=…` 作品列表、`group_by` 计数都算 |

- 匿名额度实测 `x-ratelimit-limit: 1000`、`limit-usd: 0.1`。
- 一个标签的主题图冷启动 2 credit（兄弟列表 + 作品列表）；往上缩一格 2 credit（上级实体 + 它的兄弟列表）。
- 实体自带的 `siblings[]` 不读：subfield / field 级它给的是「该级全部节点」而不是同父兄弟，也不带 `works_count`；
  兄弟一律走同级列表端点按父过滤。适配器只管「一次请求花多少」，缓存多久是调用方（服务层）的事。
- 对方已经取消 mailto 的「礼貌池」：同一个地址带与不带 mailto，限流头逐字相同（本机对照过）。

## 8. 升级

### 从 0.5 到 0.6

- 只有加法：作品引用与名片（`EvidenceWorkRef` / `EvidenceWorkCard`）、比例裁决（`LedgerPolicy.quorum`、`EvidenceWorkTag.quorum`）、社区断言与裁决、frame 与阶梯差距、社区导出的契约；
  `EvidenceSourceId` 多了 `community`；`EvidenceRecord.data_provenance?`；三条图注、三个设置项与设置组 `community`。
- 不设 `quorum`、不配 `community` 端口、设置 `community.apply` 为缺省 `off` 时，服务层与账本的输出与 0.5.0 相同。
- `presentWorkTags` 每行多 `quorum_text`。自己写词典的：多了 `communityState`、`verification`、`facet`、`annotationKind`、`communityIssue`、`exportIssue`、`ladderField` 七节和一组 `text` 模板——类型会指出哪些没写。
- 自己实现外部源的：不受影响。想让读者贴 DOI 看名片的：`createOpenAlexClient().fetchWorkCard(parseWorkRef(input))`（三态，404 是 `not_found` 不是失败）。

### 从 0.4 到 0.5

- 只有加法：引用边可以带 `purpose`（`EvidenceCitationPurpose`；新常量 `EVIDENCE_CITATION_FUNCTIONS`、`EVIDENCE_CITATION_DECLARERS`）、
  入库问题 `unknown_citation_function`、`OnsiteArticle.references` 的对象形式可以带 `functions` / `declared_by`、
  `IntakeResult.purposes`、`intakeArticles(...).purposes`、`buildRecordEdges` 的选项 `purposes`。
- 新的视图模型：`presentCitations`、`presentArticleContext`；`presentWorks` 每行多 `kind_label` / `kind_text` / `kind_hint`。
- 自己写词典的：多了 `citation`（`label` / `phrase` / `meaning` / `declarer`）、`studyDesignMeaning`、`publicationTypeMeaning` 三节和一组 `text` 模板——类型会指出哪些没写。
- 想让读者看到「为什么引」：在参考文献编辑器里让作者（或编辑）给每条参考文献选用途，存下来，映射到 `references` 的对象形式。不填也照常用，只是每条引用都显示「没说明」。

### 从 0.3 到 0.4

- 只有加法：往里一层（`EvidenceMapData.children` / `children_partial`）、作品细节（`EvidenceRecord.venue` / `oa_url` / `topics` / `cites`）、
  审阅门槛（`reviewed_at`、设置 `onsite.reviewGate`、`onsite_pending` / `pending`、入库问题 `awaiting_review`）、图注 `primary_location_only`。
- 自己实现外部源的：可以加一个可选方法 `children(level, id)`；没有它照常用，图谱只是不带往里一层。
- 自己写词典的：多了 `venueType` 一节和一组 `text` 模板（下钻、`onsite_pending`）——类型会指出哪些没写。
- 服务层的示例作品缓存键换了，升级后每个节点第一次请求会重新取一次示例（1 credit）。
- 行为上：`presentEvidenceMap` 多一个 `children` 字段；几句英文计数改成「Articles: 3」的写法（不再出现「1 articles」），按字符串断言的测试跟着改。

### 从 0.2 到 0.3

- **破坏性一处**：`EvidenceEffect.value` 可以是 `null`（没有点估计，只有精确 p 与样本量——这样的研究能进信天翁那一级）。
  读 `effect.value` 的地方改用 `pointEstimate(effect)`（有限的数才返回，否则 `null`）；TypeScript 会把要改的地方都标出来。旧写法 `NaN` 引擎照样当作「没有」。
- `resolveTopicForTag` 配上时多带 `confidence`（`exact` / `first_hit`），并且候选里有同名主题时取同名的（以前只看第一条）；
  对整个返回对象做相等断言的测试要加上这个字段。服务层的机器绑定同样优先同名候选，它的缓存键换了，升级后第一次请求会重新问一次（自动补全 0 credit）。
- 汇总那句话的数字：同一句里同一个小数位，负号用 U+2212（`−`）；按字符串断言的测试跟着改。
- 其余都是加法：偏倚风险、证据确定性、敏感性分析（第 5 节），入库问题 `ci_without_estimate` 等。

### 从 0.1 到 0.2

- 站内来源的 `source` 值改为 `'onsite'`，记录 id 前缀随之变成 `onsite:`；按旧 id 存的缓存作废即可。
- `EvidenceCaveat` 从 dimensions.ts 挪进了契约，从 `scholar-meta` 主入口导入不受影响。
- 信天翁级现在真的要求精确 p（`effect.p_value`）；汇总另要求同一结局方向与同一研究设计。
- 其余都是加法：可选字段、联合成员、新入口。

## 9. 接社区标注导出（可选，0.6.0）

公开的标注平台把裁决发成一份静态导出（清单 + 作品分片，CC0）。宿主**自己**拉文件、校 sha256、缓存、定时刷新（失败保留上一份——失败不等于空），
引擎只负责验形与装配，不拉文件、不认识任何平台：

```ts
import { readCommunityExport, createCommunityPorts, mergeWorkTagSources } from 'scholar-meta'
import { createEvidenceService } from 'scholar-meta/service'

// 先解析再交给引擎：manifest 是对象；每个 works/<hh>.jsonl 按行 JSON.parse 成一个作品数组，一片一个数组（传原文会整片记 not_an_object 并跳过）。
// bindings.json / concepts.json / frames.json 有就一起解析后放进第三个参数。
const parsed = readCommunityExport(manifest, shardArrays, { bindings, concepts, frames })   // 契约主次版本对不上 ⇒ ok: false；坏条目逐条报在 issues，不抛
if (parsed.ok) {
  const community = createCommunityPorts(parsed.value, { tagStates: 'present_only', minVerification: 'double' })
  service = createEvidenceService({
    onsite, bindings,
    workTags: mergeWorkTagSources([hostLedger, community.workTags]),   // 宿主账本优先（先到先得）
    community: community.articles,                                     // 设置 community.apply = tags_and_records 时社区记录进图谱
    settings,
  })
}
```

| 设置 | 缺省 | 含义 |
|---|---|---|
| `community.apply` | `off` | `tags_only`：只把社区标签并进账本（宿主用 `mergeWorkTagSources`）；`tags_and_records`：社区记录也进标签级与主题级图谱，与外部示例同一篇时留社区记录 |
| `community.minVerification` | `double` | 社区抄的数字至少要第二个人盲复录一致才进记录（传给 `createCommunityPorts`）。`single` 只放行「已成立、核验档是单人」的行；平台按缺省策略（数字要盲复录）裁决时，一个人抄的行是待定，待定的行哪一档都拿不到，这时 `single` 与 `double` 效果相同。只有平台在导出策略里关掉了盲复录要求（`policy.row.require_re_extraction: false`）、这一行又经别人认可成立时，`single` 才比 `double` 多拿到数字 |
| `community.tagStates` | `present_only` | 只把「有」交给账本合并——merge 模式下任何非「有」的结论都会去掉作者原标签 |

规则：pending 不是立场，不进统计；`reviewed` 只有编辑层核验的行才为 true，`independence_verified` 只由编辑层的独立性断言置 true——社区抄录本身不出汇总菱形：标签图与主题图里只要有一条带数字的社区记录就不合，数值这边没有别的问题时 `pooling.reason` 是 `community_numbers`（尺子不同、缺区间等照旧先报），能不能合以合成表（`buildSynthesisTable`）为准；
有没解决的抄录冲突的行，语境带 `extraction_conflict: true`，合成表里照常列出、所在的格不汇总（0.6.18）。自己从裁决拼语境的，照 `decision.issues` 里有没有 `extraction_conflict` 填。`verification` 为 `editor` 而 `re_extractions` 为 0，说明编辑认可了、没有第二个人独立重抄出一致的数（有没有人抄出不同的数，看 `extraction_conflict`），出图时宜照实标明；
`ok: true` 不等于数据可用：`issues` 里有 `not_an_object`（分片，或附带的 `bindings` / `concepts` / `frames` 给了却不是数组）/ `too_many_works`，或读到的作品数不等于清单各分片 `works` 之和，都应当当成这次刷新失败、保留上一份。引擎不校 sha256，宿主拉文件时按清单核。

**自己装配图谱的宿主：两个函数（0.6.1）。** 不走服务层的宿主不必自己写拉取与合并：

```ts
import { refreshCommunityExport, mergeCommunityRecords } from 'scholar-meta'

// 定时任务（服务端，例如每小时）：get 用宿主自己的服务端取数，sha256 对 UTF-8 文本算
const r = await refreshCommunityExport({ base: EXPORT_BASE, get: (url) => serverFetch(url), sha256, previous: await loadSnapshot() })
if (r.status === 'updated' && r.snapshot) await saveSnapshot(r.snapshot)   // 快照是普通对象，直接存成 JSON；updated 时一定非空，类型上要自己判一下
if (r.status === 'failed') log(r.reason, r.path, r.issues)            // 上一份原样还在，失败不等于没有数据

// 装配一张图时
const { community, external } = mergeCommunityRecords(await loadSnapshot(), { tags: siteTags, external: externalRecords, settings })
```

`tags` 传这张图的站内标签，任何写法都行（标签级是当前标签，主题级是对应到该主题的站内标签）；`settings` 是宿主存的引擎设置，只看 `community.apply` 与 `community.minVerification`。

社区记录有两种取法，粒度不同：

| 取法 | 粒度 | 出处字段 |
|---|---|---|
| `community.articles.listArticles({ tagKeys })` → `intakeArticles(rows, { source: 'community', source_label, license, retrieved_at })`（服务层 `tags_and_records` 就是这样做的） | 一篇一条 | `provenance` 里有来源名与许可；**没有** `data_provenance` |
| `community.records({ minVerification })` | 一个结果行一条 | 有裁决的行带 `data_provenance`（层级、谁裁决、原文位置）；不按标签过滤，宿主用 `recordTagKeys` 自己筛 |

`tagKeys` 是引擎 `normalizeTag` 形的键；宿主若以别的形式存标签，查之前先过一遍 `normalizeTag`。
宿主不用服务层、自己装配图谱时，按上表任取一种，自己与外部示例去重（同 DOI 或同 OpenAlex 编号只留社区那条）。
「同 OpenAlex 编号」认三处：社区作品的主编号、它的别名（`aliases`）、名片上的编号（`card.id`）；别名里的 `doi:…` 也按同 DOI 认。`listArticles` 交回的每一行为此带一个 `aliases` 数组（只用来认同一篇，不进记录）；自己实现社区端口的，行里带上 `aliases` 就同样认，不带则只按 DOI 与主编号认。只有变成了记录的行才算数：没通过验形的行不会让外部示例少一篇。
记录都带 `source: 'community'` 与导出清单里的许可，脚注分开印。`presentEvidenceMap` 把它们与外部示例分开数、分开说：`community_count` 是社区记录几篇，`external_count` 只数外部文献库的示例，`counts_text` 里社区记录单独一句，图注带 `community_annotated`；外部层没接上、这次没问成或没有对应的主题时，提示与绑定卡上的状态句说的都是「只有站内文章和社区标注的记录」，不说「只有站内文章」。文章页可以放一条到平台页面的深链让读者去标注，不需要别的接口。

### 作品多了以后：按分片存（0.6.3）

整份快照把全部作品放进一个 JSON 值。作品少的时候这是最省事的存法；作品多了以后有三处开始吃力：导出里改一篇，刷新就要整份重下、整份重写；
这个值本身可能超过宿主存储单个值的上限；装配一张图时，要么进程里常驻着解析好的整份快照，要么每张图把整份 JSON 解析一遍。
0.6.3 加了另一种存法：宿主实现一个五个动作的存储端口，引擎按分片存、只下载变了的分片。整份快照的两个函数照旧保留，不必迁移。

**什么时候该换。** 下面是 2 万篇、256 片的合成导出在一台机器上跑一次 `scripts/bench-community-shards.mjs` 的输出——**一次本机实测，不是容量承诺**，
数字随机器、存储与数据形状而变；自己的数据可以用同一个脚本重跑（`pnpm build && node --expose-gc scripts/bench-community-shards.mjs`）。
环境：Node v22.23.4 · linux/x64 · 合成导出 20000 篇、256 片 · 标签 长尾（权重 1/r）抽样 · 引擎契约 0.6.2。分片存储一列用的是内存参考实现（值进出各过一遍 JSON），真实存储还要加上网络往返。

刷新（各跑一次；耗时含核哈希、解析、验形与写进存储）：

| 路径     | 场景                               | 结果                                | 耗时    | 下载文件数 | 下载字节 | 写进存储                      | 堆内存峰值增量（粗略） |
|----------|------------------------------------|-------------------------------------|---------|------------|----------|-------------------------------|------------------------|
| 整份快照 | 全量（首次）                       | updated                             | 743 ms  | 260        | 52.42 MB | 1 个值 / 52.44 MB             | 124.98 MB              |
| 分片存储 | 全量（首次）                       | updated（下载 256 片、复用 0 片）   | 876 ms  | 260        | 52.42 MB | 256 片 + 索引 2 次 / 52.83 MB | 158.24 MB              |
| 整份快照 | 无变化                             | unchanged                           | 182 ms  | 4          | 0.03 MB  | —                             | 53.86 MB               |
| 分片存储 | 无变化                             | unchanged（下载 0 片、复用 256 片） | 5.3 ms  | 4          | 0.03 MB  | —                             | 0.69 MB                |
| 整份快照 | 改 1 篇                            | updated                             | 701 ms  | 260        | 52.42 MB | 1 个值 / 52.44 MB             | 129.07 MB              |
| 分片存储 | 改 1 篇                            | updated（下载 1 片、复用 255 片）   | 10.3 ms | 5          | 0.19 MB  | 1 片 + 索引 2 次 / 0.94 MB    | 3.46 MB                |
| 整份快照 | 改 100 篇（落在 86 片）            | updated                             | 667 ms  | 260        | 52.46 MB | 1 个值 / 52.48 MB             | 121.14 MB              |
| 分片存储 | 改 100 篇（落在 86 片）            | updated（下载 86 片、复用 170 片）  | 288 ms  | 90         | 17.58 MB | 86 片 + 索引 3 次 / 18.73 MB  | 67.17 MB               |
| 分片存储 | 无变化（顺带清掉上一版退下来的键） | unchanged（下载 0 片、复用 256 片） | 6.9 ms  | 4          | 0.03 MB  | 0 片 + 索引 1 次 / 0.39 MB    | 1.63 MB                |

存下来的大小：

| 东西                    | 大小     |
|-------------------------|----------|
| 整份快照 JSON（一个值） | 52.48 MB |
| 分片存储：索引 JSON     | 398.4 KB |
| 分片存储：256 片合计    | 52.42 MB |
| 分片存储：单片平均      | 209.7 KB |

合并一张图（耗时取多次的中位数 / 堆内存峰值增量，粗略）。「已在内存」假定进程里常驻着解析好的快照；「从存储取」每张图先把整份 JSON 解析出来；
标签是按长尾抽的（200 个标签，第 r 个的权重 1/r）：

| 标签               | 带它的作品 | 出的记录 | 整份快照·已在内存  | 整份快照·从存储取 | 分片存储           | 读的分片  | 读到的作品 | 两条路结果相同 |
|--------------------|------------|----------|--------------------|-------------------|--------------------|-----------|------------|----------------|
| 大标签（人人都有） | 20000      | 20000    | 130 ms / 29.63 MB  | 405 ms / 95.16 MB | 421 ms / 103.59 MB | 256 / 256 | 20000      | 是             |
| 200 个里最常见的   | 10828      | 10828    | 85.2 ms / 14.00 MB | 362 ms / 89.20 MB | 386 ms / 87.59 MB  | 256 / 256 | 20000      | 是             |
| 200 个里居中的     | 147        | 147      | 15.8 ms / 5.79 MB  | 288 ms / 73.14 MB | 135 ms / 30.75 MB  | 107 / 256 | 8343       | 是             |
| 200 个里最少见的   | 63         | 63       | 18.7 ms / 5.40 MB  | 280 ms / 73.00 MB | 66.8 ms / 15.83 MB | 54 / 256  | 4247       | 是             |

怎么读这几张表：

- **换存法省的是刷新与存储**：没变时不碰分片，改一篇只下载、只重写那一片；存储里最大的值是索引（2 万篇时约 400 KB，随分片数与标签种类增长；每次合并都要读它）与单个分片（平均约 210 KB），不再有 50 MB 的单个值。首次全量并不更快。
- **装配一张图不会比「快照常驻内存」更快**。分片是按作品键分的，不是按标签分的：常见的标签每一片里都有，所有分片都要读；
  只有带它的作品数明显少于分片数的标签才读得少。均匀抽标签时（每个标签约 400 篇）同一份数据要读 190–220 片。
  进程能常驻整份快照、刷新成本也不在意的宿主，不必换。
- 进程不能常驻快照（每个请求一个新进程、内存紧）时，与「每张图解析整份 JSON」比，少见标签省得多，常见标签差不多。
  这种宿主通常还要在自己这一层按标签缓存合并结果（以索引的 `fetched_at` 当缓存键的一部分）。

**端口。** `CommunityShardStore` 五个动作，宿主用自己的表或键值存储实现：

| 动作 | 要求 |
|---|---|
| `readIndex()` | 回上次写进去的索引；没有回 `null` |
| `writeIndex(index)` | **原子**：要么整个换成新的，要么还是旧的。索引是普通对象，直接存成 JSON |
| `readShard(key)` | 回这个键下的作品数组；没有回 `null` |
| `writeShard(key, works)` | **原子**：读的人不会读到写了一半的值。同一个键重复写的总是同样的内容 |
| `deleteShard(key)` | **幂等**：删不存在的键不算错（清理会重复做，不许抛） |

键是不透明字符串（引擎用「清单里的路径 + `@` + sha256」，宿主不要解析它，也不要自己拼）；只含字母、数字与 `_ - . / @`，存储的键名规则不收这些字符时由宿主自己转义。
不需要跨调用的事务，也不需要「列出所有键」。存储**不能自己淘汰分片**（不要给分片设过期时间）。失败就抛，引擎接住。
`createMemoryShardStore()` 是内存里的参考实现，测试与本地试用可以直接拿来用。

```ts
import { refreshCommunityShards, mergeCommunityRecordsFromShards } from 'scholar-meta'
import type { CommunityShardStore } from 'scholar-meta'

const store: CommunityShardStore = {
  readIndex: () => kv.getJson('community/index'),                        // 没有 ⇒ null
  writeIndex: (index) => kv.putJson('community/index', index),
  readShard: (key) => kv.getJson(`community/shard/${key}`),              // 没有 ⇒ null
  writeShard: (key, works) => kv.putJson(`community/shard/${key}`, works),
  deleteShard: (key) => kv.delete(`community/shard/${key}`),
}

// 定时任务（服务端，例如每小时；与体检放进同一个互斥，同一时刻只跑一个）：get 与 sha256 同 refreshCommunityExport
const r = await refreshCommunityShards({ base: EXPORT_BASE, get: (url) => serverFetch(url), sha256, store })
if (r.status === 'failed') log(r.reason, r.path, r.issues)                // 生效的那一版原样还在
if (r.cleanup_failed > 0) log('cleanup', r.cleanup_failed)                // 不致命：没删掉的键下次再删

// 装配一张图时
const m = await mergeCommunityRecordsFromShards(store, { tags: siteTags, external: externalRecords, settings })
if (!m.ok) log(m.reason)                                                  // 没读成 ≠ 没有：社区为空、外部示例原样，页面上如实说明
const { community, external } = m
```

`mergeCommunityRecordsFromShards` 的结果与对整份快照调 `mergeCommunityRecords` 相同（同一段代码），参数也相同；`community.apply` 关着或没有标签时不读存储。
只想拿作品、不要记录时用 `readCommunityShards(store, { tags })`：它回的是含这些标签的分片里的**全部**作品（分片的标签清单是超集），要哪些自己再筛。

**刷新的次序与失败。** 读索引 → 拉清单与附带文件 → 哈希没变的分片不下载 → 变了的逐片下载、核 sha256、验形 →
全部验过之后才动存储：重读一次索引，生效的一版没被别人换过才往下走 → 清掉上次留下的待清理键 → 把要写的键记进索引的 `pending`，逐片写到新键 → 最后换索引。

- 任何一步不成，返回 `failed` 与原因，**索引里生效的分片清单不动**，读到的还是上一版完整数据。原因是整份快照的那几种（`unreachable` / `bad_path` / `hash_mismatch` / `bad_json` / `bad_export` / `incomplete` / `host_error`），再加 `store_error`（端口抛了）与 `superseded`（这次刷新期间别的刷新已经换成了新版，这一次停手）。从不抛。
- **动存储之前就失败的（取不到、核不过、验形不过、时钟抛错、`superseded`），存储一个字不写、一个键不删**：上次留下的旧键等下一次成功的刷新再清。
- 写到一半被杀：新键已经记在 `pending` 里，下次成功的刷新把其中用不上的删掉，这一版还要用的原地重写。首次刷新写到一半时，读的人看到的是「还没有」（`no_index`），不是「空的」。
- 换索引时旧键不马上删，记进 `retired`，**下一次刷新才删**——正在读旧版的请求有一个刷新周期的时间读完。所以刷新间隔不要短于一次装配的最长耗时；清理时绝不删生效清单里的键，也不删这一版马上要用的键。
- 同一次下载的分片之间有同一篇作品 ⇒ 刷新失败（`incomplete`）。新下载的分片与没变的分片有同一篇时刷新看不到：读取时只留先读到的一条，`readCommunityShards` 的 `duplicates` 记着条数；要整份核对仍可用 `refreshCommunityExport`。
- 索引指着的分片读不到（`missing_shard`）说明存储丢了东西。刷新不会自己发现（没变的分片它不去读），丢片之后它照旧报 `unchanged`，远端改了别的片时报 `updated`——**刷新报成功不等于存储完好**。怎么发现、怎么恢复见下面「丢了分片」。
- **接入验收必须过的一条：刷新与体检放进同一个互斥里**（数据库的咨询锁、带过期时间的锁行、只有一个实例的定时任务都行），多实例部署时锁要跨实例。
  引擎动存储之前会重读一次索引，发现别的刷新已换成新版就停手报 `superseded`——这只缩小撞上的窗口，**代替不了互斥**：重读之后才撞上的，后换索引的那一次会盖掉前一次，还可能删掉对方正在写的分片。
  常见到 `superseded`，说明互斥没做好。
- 校验码是对**解码后的文本按 UTF-8 再编码**算的：`sha256` 收到的是 `text()` 交回的字符串。平台的导出不带 BOM；宿主的 `text()` 不要自己加减字符、不要转换换行。

**丢了分片：先体检，再删索引重刷。** `checkCommunityShards(store)` 读一次索引，再把索引里生效的每一片各读一次，只读不写、从不抛：

```ts
import { checkCommunityShards } from 'scholar-meta'

const c = await checkCommunityShards(store)
// c.ok          每一片都读到了，而且与索引记的对得上
// c.reason      'damaged' 有缺的或对不上的 · 'store_error' 端口抛了（没读成，不等于缺）· 'no_index' 没有可用的索引 · 完好为 null
// c.missing     存储里没有的片（清单里的路径）
// c.mismatched  读到了但对不上的片：{ path, why }，why 是 'works' 篇数 · 'tags' 出现过的标签键 · 'shape' 不是作品数组 · 'key' 索引里的键与校验码对不上
// c.unreadable  读的时候端口抛了的片
// c.shards / c.checked  索引里的片数 / 读到且对得上的片数
```

- **什么时候跑。** 定时跑（比如每天一次，或每隔若干次刷新），读到 `missing_shard` 时也跑一次。它要把每一片都读一遍，所以不要放在每次装配图的路上。`reason` 是 `damaged` 就告警并恢复；是 `store_error` 说明这次没查成，过一会儿再查，不要当成丢片去重建。
  **不要与刷新同时跑**：体检先读索引、再按那一版索引逐片读，中间要是跨过了刷新，刚退役、已被删掉的旧分片会被误报成 `missing`。所以要和刷新放进同一个互斥里（见上一段的验收项）；偶尔漏了锁，报 `damaged` 以后先再体检一次，两次都报同样的片再动手恢复。
- **怎么恢复。** 引擎不替宿主修。宿主把**自己存的索引**删掉（端口没有「删索引」这个动作，在自己的表或键值存储上删；删完 `readIndex` 回 `null`），再调一次 `refreshCommunityShards`：没有索引 ⇒ 全量下载、全量重写，然后再体检一次确认 `ok`。
- **局限一：重建期间读不到数据。** 从删掉索引到重建完成，`readCommunityShards` 与 `mergeCommunityRecordsFromShards` 回的都是 `no_index`（`ok: false`）——页面要把它当「没读成」，不当「没有研究」，也不要缓存。重建要把所有分片下载一遍，耗时与首次全量相同。
- **局限二：重建时远端已经换了版，会留下孤儿键。** 索引删掉以后，引擎不再知道旧版有哪些键（端口没有「列出所有键」）。远端没换版时，重建写的是同样的键，原地盖掉，不留东西；远端换过版，旧版里内容变了的那些分片的键就没人记得，永远留在存储里，占地方但不会被读到。在意的话，宿主在自己的存储上按前缀列出分片键，删掉不在新索引 `shards[路径].key` 里的那些——先确认没有刷新在跑。
- **体检核什么、核不了什么。** 核的是索引记着的东西：每一片在不在、篇数、这一片里出现过的标签键、作品的形状，以及索引里的键是不是「路径@校验码」且与清单里的校验码一致。**内容的校验码核不了**：校验码是对导出原文算的，存储里放的是解析后的作品；篇数与标签都没变的改动（例如只改了题名）体检看不出来，读取时也照常交出。要逐字核对内容，只能删索引重刷。

## 10. 研究框架与「同议题」（可选，0.6.4）

一篇论文研究的是谁、用了什么、对比什么、量什么——标签经概念词表分成这几组，再按组对齐，圈出「做同一件事」的研究。
设计与依据见 Wiki 的 [研究框架](wiki/Study-frames.md)。只圈研究、不合并任何数字；森林图仍只来自核对过的结果行。

```ts
import { readCommunityExport, studyFrameFromCommunity, alignStudyFrames, presentFrameNeighborhood, checkConceptHierarchy } from 'scholar-meta'

export function neighborhoodOf(workId: string) {
  const read = readCommunityExport(manifest, shardArrays, { concepts })            // 见第 9 节；用了 refreshCommunityExport 的，快照里的 snapshot.export 就是它
  if (!read.ok) return null                                                        // 契约版本对不上：不出这一块（read.value 这时不存在）
  const exp = read.value
  if (checkConceptHierarchy(exp.concepts).length > 0) return null                  // 词表有环、超过 3 级、上位不存在…：先修词表
  const frames = exp.works.map((w) => studyFrameFromCommunity(w, exp.concepts, { suggestions: modelSuggestionsOf(w.work_id) }))
  const seed = frames.find((f) => f.work_id === workId)
  if (!seed) return null                                                           // 导出里没有这一篇
  const nb = alignStudyFrames(seed, frames, exp.concepts)        // 三圈、逐槽说明、干预 × 结局、缺数字的队列
  return presentFrameNeighborhood(nb, { locale: 'zh' })          // 四组芯片（注明模型建议 / 社区确认）、各圈列表、地图、提示
}
```

- 标签不必标明属于哪一组：它解析到哪个概念，就进那个概念的分面对应的组（研究对象 / 干预 / 对照 / 结局）。解析不到的进「其他」，照样参与「共享标签」。
- 模型建议是可选输入，进框架时标 `source: 'model'`，页面要写明不计票。
- 作品多时在服务端算好每篇的邻居再下发，浏览器不必拉全部作品。
- 要算**每一篇**的邻居（例如导出时一次算完）时，用 `alignStudyFramePool(frames, exp.concepts, opts)`，不要对每一篇各调一次 `alignStudyFrames`：
  它返回一个数组，每一项就是拿那一篇当种子、在同一个池里调 `alignStudyFrames` 的结果（逐字相同，参数也相同），项里的 `seed` 说明是哪一篇；
  先后＝各作品键在池里第一次出现的先后。同一个作品键出现多次时只留一份（规则与逐篇函数相同）。快在两处：「人人都有」的统计整池只做一次；
  按概念、上位、标签键、主题建了索引，只比可能进圈的作品。合成池上本机实测快 5–7 倍（`pnpm build && node scripts/bench-frame-pool.mjs`，一次本机实测，不是容量承诺）；耗时仍随篇数的平方涨，只是系数小了。

### 别的标注平台怎么接这个引擎

引擎只认一份公开的导出格式（`EvidenceCommunityExport`：清单 + 作品分片 + 词表 + 绑定 + 框），不碰任何平台的账本、投票方式或账号体系。
任何平台照这个格式导出，就能用上面所有功能：

1. **只给结论**（推荐）：平台自己决定每个标签成立与否，作品里写 `tags[].state` 与票数（`support`）。投票规则由平台定，引擎不重算。
2. 平台没有自己的裁决逻辑时，可以把原始断言交给 `resolveAnnotations`，由引擎按它的层级与比例规则代算。
3. 导出前跑两道检查：`readCommunityExport`（形状、契约版本、状态取值、不许带摘要……逐条报 `issues`，不抛）与
   `checkConceptHierarchy`（词表能不能拿来对齐）。两道都没有问题，引擎读到的就是平台想表达的。

## 11. 排错：常见现象先查什么

| 现象 | 先查 |
|---|---|
| 标签没有外部层 | 是不是被编辑否决了、`binding.machinePolicy` 是不是 `off`、这个标签有没有计入的站内文章、外部端口配了没有、这次取数成功没有 |
| 账本新加的标签在图上看不见 | `listArticles` 按标签查时，有没有把「只在账本里有这个标签」的作品也返回；`ledger.apply` 是不是 `off` |
| 同级意见分歧后计数变少 | 有争议（`disputed`）的标签按规则不计入，不是少数服从多数 |
| 开了审阅门槛后文章不计入 | `reviewed_at` 是不是有效时间；接入方有没有重算资格；待审数量有没有展示 |
| 有方向却不出信天翁图 | 至少要两条同时有方向、精确 p（0 到 1 之间）与正的样本量 |
| 有森林图却没有汇总菱形 | 看 `pooling.reason`：至少 5 条，度量、结局方向、研究设计都一致，每条都有区间，并且图里没有带数字的社区记录（`community_numbers`）；再看 `estimate` 是不是 `null` |
| 饼图灰着 | 这一维是不是互斥、有值的桶是不是超过 8 个、站内分母够不够 30 |
| 读口回 503，或客户端拿到 `null` | 外部请求、预算、端口、返回形状、账本或文章源里有一处没成；这是「这次没取到」，不能说成「没有研究」 |
| 改了设置却没变化 | 四层缓存分别查：现读设置的短缓存（缺省 10 秒，可调 `refresh()`）、服务层的派生缓存、HTTP 缓存、CDN |

读口的状态码除第 3 节列的以外还有两个：405（只收 GET / HEAD，正文 `{ error: 'method_not_allowed' }`）与 500（没被服务包成结果的异常，正文 `{ error: 'internal' }`）。
失败的正文都是 `{ error: 码 }`，不回显输入，一律 `Cache-Control: no-store`；被设置关掉的路由回 404。
`tags/graph` 的 `min_support` 收 1–50、`max_nodes` 收 1–200。
标签（`tag` 参数与 `tags/graph` 的 `focus`）有两道长度上限，过了哪一道都回 400 `invalid_input`，不截断：原文最长 200 个字符；归一后最长 100 个字符（去掉开头的 `#`、首尾空白、全角折成半角之后的长度，就是导出的常量 `TAG_MAX_LENGTH`，与外部索引查询的上限一致）。所以 101 到 200 个字符的普通标签会被拒；原文 200 个字符以内、归一后不超过 100 的照常。
读口的 `id` 传裸的外部编号（如 `T10537`），编辑绑定里的 `topic_id` 带前缀（`openalex:T10537`），两处不要混用。

## 12. 不连外网的最小例子

想先核对自己的渲染链时，用内存里的文章源就够了。下面这段不发任何网络请求（`Request` 直接交给处理函数）：

```ts
import { presentEvidenceMap } from 'scholar-meta'
import { createEvidenceService, createMemoryOnsiteSource } from 'scholar-meta/service'
import { createEvidenceHandler } from 'scholar-meta/http'

const evidence = createEvidenceService({
  onsite: createMemoryOnsiteSource([
    { id: 'demo-1', title: 'Example study', tags: ['sleep'], study_design: 'rct', direction: 'favours' },
  ]),
})

const result = await evidence.getTagMap('sleep')
if (result.ok) console.log(presentEvidenceMap(result.data, { locale: 'zh' }))
else console.log(result.error)

const handler = createEvidenceHandler(evidence)
const response = await handler(new Request('https://example.invalid/api/evidence/map?tag=sleep'))
console.log(response.status, await response.json())
```

例子只申报了方向，没有编造效应量或区间，所以出的是方向一级的视图。内存实现只用于演示与测试，进程一结束内容就没了。
这段用了顶层 `await`，存成 `.mjs`（或工程是 ES 模块时的 `.js` / `.ts`）就能跑。CommonJS 的工程把三行 `import` 换成 `require`，其余放进一个 `async` 函数里；
仓库说明（README）「怎么装、怎么用」一节有不用顶层 `await`、两种模块写法都能原样运行的同一个例子。

### 外部索引这一侧也想离线核对

随包的 OpenAlex 入口的 `fetch` 可以换成自己的。下面是一组最小的假响应，照着对方公开接口回的形状写：四种请求各一条，外加记额度的响应头。
它同样不发任何网络请求：

```ts
import { createOpenAlexClient } from 'scholar-meta/openalex'

// 实体的 id 是完整地址，引擎自己取最后一段；额度从响应头 x-ratelimit-credits-used 读，没有这个头按 0 记
const TOPIC = { id: 'https://openalex.org/T10985', display_name: 'Sleep', works_count: 1200 }
const reply = (body: unknown, credits: number, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-ratelimit-credits-used': String(credits) } })

const fakeFetch = async (input: string | URL | Request): Promise<Response> => {
  const url = String(input)
  // ① 候选主题（自动补全，0 额度）：results 里每项要有 id 与 display_name
  if (url.includes('/autocomplete/topics?')) return reply({ results: [TOPIC] }, 0)
  // ② 主题实体（0 额度）：上级三级内联在 subfield / field / domain 里
  if (url.includes('/topics/T10985')) return reply({
    ...TOPIC, description: 'Sleep and its disorders',
    subfield: { id: 'https://openalex.org/subfields/2802', display_name: 'Behavioral Neuroscience' },
    field: { id: 'https://openalex.org/fields/28', display_name: 'Neuroscience' },
    domain: { id: 'https://openalex.org/domains/1', display_name: 'Life Sciences' },
  }, 0)
  // ③ 列表（1 额度）：同级兄弟与示例作品都是 { meta: { count }, results: [...] }
  if (url.includes('/topics?')) return reply({ meta: { count: 2 }, results: [TOPIC, { id: 'https://openalex.org/T10986', display_name: 'Circadian rhythm', works_count: 900 }] }, 1)
  // ④ 分组计数（1 额度）：group_by 里每项是 { key, key_display_name, count }，meta.count 是过滤后的总数
  if (url.includes('group_by=')) return reply({ meta: { count: 2 }, group_by: [{ key: '2024', key_display_name: '2024', count: 2 }] }, 1)
  if (url.includes('/works?')) return reply({ meta: { count: 1 }, results: [
    { id: 'https://openalex.org/W1', doi: 'https://doi.org/10.1234/example', title: 'Example study', publication_year: 2024, type: 'article', cited_by_count: 3 },
  ] }, 1)
  return reply({ error: 'not found' }, 0, 404)
}

const openalex = createOpenAlexClient({ fetch: fakeFetch, log: () => {} })
console.log('标签 → 主题', await openalex.resolveTopicForTag('sleep'))        // { kind: 'matched', external_id: 'T10985', …, confidence: 'exact' }
const bundle = await openalex.fetchNodeBundle('topic', 'T10985')
console.log('节点与上级', bundle?.node.display_name, bundle?.ancestors.map((a) => a.level), bundle?.siblings.length)
const works = await openalex.fetchWorksForTopic('T10985')
console.log('示例作品', works?.map((w) => w.title), works?.map((w) => w.study_type))   // 外部源不带研究设计，恒为 null
const byYear = await openalex.groupByWorks('primary_topic.id:T10985', 'publication_year')
console.log('分组计数', byYear?.total, byYear?.groups)
console.log('今天花掉的额度', openalex.creditsSpentToday())                    // 3：兄弟列表、示例作品、分组计数各 1

// 对方出错（非 2xx、超时、正文不是 JSON）都是「这次没问成」：解析回 { kind: 'error' }，取数回 null——不是 no_match，也不是空数组
const down = createOpenAlexClient({ fetch: async () => reply({ error: 'boom' }, 0, 500), log: () => {} })
console.log('对方出错时', await down.resolveTopicForTag('sleep'), await down.fetchWorksForTopic('T10985'))
```

要走完整条链（标签 → 外部层 → 图谱），把同一个 `fakeFetch` 交给 `createOpenAlexSource({ fetch: fakeFetch })`，再作为 `external` 传给 `createEvidenceService`。
假响应只证明自己的接线与渲染对；对方接口真实的形状与额度以它的公开文档与响应头为准。

## 13. 设置键与缺省值

后台插件页（第 6 节）存的就是下面这些键。优先级：后台给了且合法的值 > 代码里的选项 > 缺省值；认不出的键忽略，不合法的值退回缺省并记进 `issues`。
类型、范围与生效方式以 `src/settings.ts` 的注册表为准，同一份内容也在仓根的 `scholar-meta.manifest.json` 里。

| 设置键 | 缺省值 |
|---|---|
| `binding.machinePolicy` | `first_hit`（另有 `exact_only`、`off`） |
| `external.gate` | `onsite_tags_only`（另有 `any`） |
| `external.dailyCreditBudget` | 5000 |
| `external.sampleSize` | 25（1–50） |
| `external.maxReferenceDois` | 200 |
| `cache.resolveDays` / `cache.bundleDays` | 30 / 30（天） |
| `cache.sampleDays` / `cache.countsDays` | 7 / 7（天）。设置里只显示整天：代码选项按秒给、不到半天的显示 1 天，实际仍按给的秒数算；0 天是新取回的立即过期：仍会调 `cache.set`、时长传 0，接外部缓存的要把 0 当立即过期，不要当永久；已经存下的到期前仍会用到（要立刻失效，清宿主的缓存） |
| `onsite.label` / `onsite.license` | `On-site articles` / `unspecified` |
| `onsite.reviewGate` | `off`（另有 `reviewed_only`） |
| `graph.minSupport` / `graph.maxNodes` | 2 / 60 |
| `http.cacheMaxAge` | 300（秒） |
| `http.route.map` / `.counts` / `.tagCounts` / `.tagGraph` | 都是 `true` |
| `ledger.modelMinConfidence` | 50（百分数） |
| `ledger.reviewTier` / `ledger.apply` | `editor` / `merge` |
| `community.apply` | `off`（另有 `tags_only`、`tags_and_records`） |
| `community.minVerification` | `double`（另有 `single`、`editor`；`single` 什么时候才多拿到数字见第 9 节的设置表） |
| `community.tagStates` | `present_only`（另有 `with_negative`） |

几处容易弄错的地方：

- 「比例至少 30 篇」「汇总至少 5 条」是方法上的判据，不是设置项，后台改不了。
- 设置里的 `cache.*Days` 单位是天；代码选项 `ttl` 的单位是秒（缺省：解析、分类包、参考文献 30 天，示例与计数 7 天，候选 1 天，站内 300 秒）。不要把天数直接当秒传。
- 每日预算记在单个进程里，按 UTC 日清零。直接建外部源而不给 `dailyCreditBudget`、也不接设置时**不限额**。多实例、重启都会让实际花费超过设的数，要全站一个数得按第 7 节接共享计数。
- 现读的设置读库失败时沿用上一次的值并记日志；保存后想立刻生效就调 `refresh()`。
