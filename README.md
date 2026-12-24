<div align="center">

# scholar-meta

**数据够画什么，就画什么。不多画，也不藏。**

一个小工具箱：把一堆研究论文，变成诚实的图。

[![check](https://github.com/sairaisaika/scholar-meta-visulization/actions/workflows/check.yml/badge.svg)](https://github.com/sairaisaika/scholar-meta-visulization/actions/workflows/check.yml)
![license](https://img.shields.io/badge/license-MIT-blue)
![node](https://img.shields.io/badge/node-%E2%89%A520-339933)
![types](https://img.shields.io/badge/TypeScript-strict-3178c6)

中文 · [English](README.en.md) · [在线演示](https://sairaisaika.github.io/scholar-meta-visulization/) · [公开标注平台](https://sairaisaika.github.io/scholar-meta-tags/)

</div>

---

## 它是干什么的

想象你想知道：「某种疗法到底有没有用？」

网上有很多论文。有的写了具体数字，有的只说「有效」或「没效」，有的什么都没说清楚。
把它们硬画成一张漂亮的图，很容易骗人。

scholar-meta 做三件事：

1. **看每篇论文带了什么数据。** 有数字就用数字，只有方向就只用方向。
2. **挑一种诚实的图。** 数据够，就画森林图（每篇研究的结果和它大概的范围，一行一篇）；不够，就退一步画简单的，并写明「还差什么」。
3. **每个数都写出处。** 从哪来、谁说的、有多少篇，都印在图下面。

## 先看看

**[打开演示页 →](https://sairaisaika.github.io/scholar-meta-visulization/)** 不用装任何东西，直接在浏览器里玩。数据是编的，页面不连网。

[![演示页：六项虚构试验的森林图](.github/images/demo-zh.png)](https://sairaisaika.github.io/scholar-meta-visulization/)

## 三样东西，怎么配合

| 名字 | 是什么 | 打个比方 |
|---|---|---|
| **scholar-meta**（这个仓，简称 SMV） | 引擎：判断能画什么图、算数、出文字 | 厨师：拿到什么菜，做什么饭 |
| **[scholar-meta-tags](https://github.com/sairaisaika/scholar-meta-tags)**（简称 SMT） | 公开标注平台：大家用 GitHub 账号给论文贴标签、投票、抄数字 | 菜市场：大家一起把菜挑好、贴上标签 |
| **你的网站** | 放文章、给读者看图的地方 | 餐厅：把饭端给客人 |

网站自己有文章也行，接 SMT 的公开数据也行，两样一起用也行。

## 怎么装、怎么用

```bash
# 编译好的安装包，挂在每个 GitHub release 上（npm、yarn 同样用这个链接）
pnpm add https://github.com/sairaisaika/scholar-meta-visulization/releases/download/v0.6.15/scholar-meta-0.6.15.tgz
```

先跑一个不用猜的最小例子：不连网、不接数据库，存成文件就能跑，看到第一份结果。

```js
// first.mjs —— 存成这个名字，然后 node first.mjs
import { presentEvidenceMap } from 'scholar-meta'
import { createEvidenceService, createMemoryOnsiteSource } from 'scholar-meta/service'
import { createEvidenceHandler } from 'scholar-meta/http'
import { createEvidenceClient } from 'scholar-meta/client'

async function main() {
  // 服务端：文章 → 服务 → 读口。这里用内存里的一篇假文章，真网站换成自己的文章查询
  const evidence = createEvidenceService({
    onsite: createMemoryOnsiteSource([
      { id: 'demo-1', title: 'Example study', tags: ['sleep'], study_design: 'rct', direction: 'favours' },
    ]),
  })
  const handler = createEvidenceHandler(evidence, { basePath: '/api/evidence' })

  // 前端：取数据 → 变成能画的东西。这里没有起 HTTP 服务，所以把请求直接交给上面的处理函数；
  // 真网站里读口与页面同源时，createEvidenceClient() 不用传参数
  const api = createEvidenceClient({
    baseUrl: 'https://example.invalid/api/evidence',
    fetch: (url, init) => handler(new Request(url, init)),
  })
  const map = await api.getTagMap('sleep')
  const view = map ? presentEvidenceMap(map, { locale: 'zh' }) : null   // null ＝ 这次没取到，别画空图
  console.log(view ? view.title : '这次没取到')
  console.log(view ? view.view.title : '')
}
main()
```

用 CommonJS（`require`）的工程，把开头四行 `import` 换成下面四行，其余一个字不用改，存成 `first.cjs` 后 `node first.cjs`：

```js
// first.cjs —— 只换开头这四行
const { presentEvidenceMap } = require('scholar-meta')
const { createEvidenceService, createMemoryOnsiteSource } = require('scholar-meta/service')
const { createEvidenceHandler } = require('scholar-meta/http')
const { createEvidenceClient } = require('scholar-meta/client')
```

两种写法印出来的都是两行：视图的标题，和这一篇研究撑得起的那一级图（例子只写了方向，没有编效应量，所以是方向一级）。
同一个例子的 TypeScript 版和逐句说明在 [接入指南第 12 节](docs/integration.md#12-不连外网的最小例子)。

接到真网站上大致是下面两段。它们是**示意，不能原样运行**：`db` 代表你自己的数据库，`listArticles` 要回的每一行长什么样见
[接入指南第 1 节](docs/integration.md#1-学术文章--onsitearticle)；前端那段要读口和页面同源（或给 `createEvidenceClient` 传 `baseUrl`），
在没有 HTTP 服务的地方单独运行只会得到 `null`。

```ts
// 服务端：一个函数装起整条链，再挂一个网址
import { createEvidenceService } from 'scholar-meta/service'
import { createOpenAlexSource } from 'scholar-meta/openalex'
import { createEvidenceHandler } from 'scholar-meta/http'

const evidence = createEvidenceService({
  onsite: { listArticles: ({ tagKeys }) => db.publicArticles({ tagKeys }) },
  external: createOpenAlexSource({ apiKey: () => process.env.OPENALEX_API_KEY, dailyCreditBudget: 5000 }),
})
export const GET = createEvidenceHandler(evidence, { basePath: '/api/evidence' })
```

```ts
// 前端（网页或手机 App）：取数据 → 变成能画的东西 → 画
import { createEvidenceClient } from 'scholar-meta/client'
import { presentEvidenceMap } from 'scholar-meta'

const map = await createEvidenceClient().getTagMap('ADHD')
const view = map ? presentEvidenceMap(map, { locale: 'zh' }) : null   // null ＝ 这次没取到，别画空图
```

一步一步怎么接，看 [接入指南](docs/integration.md)。各版本见 [Releases](https://github.com/sairaisaika/scholar-meta-visulization/releases)，改了什么见 [CHANGELOG](CHANGELOG.md)。

## 它守的规矩

- **数据不够，就不画那种图。** 画不了的图不藏起来，灰着，写明差什么。
- **没问到，不等于没有。** 外面的数据库没回话，页面说「这次没取到」，不说「没有研究」。
- **百分比要有分母。** 少于 30 篇，只给篇数，不给百分比。
- **人说了算。** 机器可以给建议，但人的决定压过机器；同一层的人意见不一致、又看不出明显多数，就标「有争议」，不算进去。
- **不按「显著 / 不显著」数票**（结果有没有过统计检验那条线）。那样数会骗人，研究越多越歪。
- **网站的文章和外面论文库的数，不画在同一根轴上。** 各写各的分母和出处。
- **引擎自己不给研究打「靠不靠谱」的分。** 编辑或别人打好分传进来，写明是谁打的；没打过分的不当成靠谱。要合起来时，另给一个去掉不靠谱研究之后的结果。
- **可以要求「先审阅、再算进来」**（设置 `onsite.reviewGate`）。没审阅的文章照常发表，只是先不算，页面写明还有几篇在等。

<details>
<summary><b>展开：它具体是怎么一步步算出一张图的</b></summary>

整条路分四步：**拿数据 → 贴标签 → 算数 → 出图**。

```mermaid
flowchart LR
  subgraph site["你的网站"]
    A["文章<br/>标签 · 研究类型 · 数字"]
    M["你的打标签模型（可选）"]
    E["编辑<br/>确认 · 裁决"]
    UI["网页 · 手机 App"]
  end
  subgraph engine["scholar-meta"]
    I["检查数据对不对"] --> T["整理标签"]
    K["标签账本<br/>人压过机器"] --> T
    T --> L["挑图<br/>证据阶梯"]
    L --> P["变成能画的东西<br/>文字 · 区间 · 出处"]
  end
  X[("OpenAlex<br/>公开论文库")] --> L
  A --> I
  M --> K
  E --> K
  E --> T
  P --> UI
```

**① 拿数据。** 三个来源：

| 来源 | 给什么 |
|---|---|
| 你网站上的文章 | 标题、标签；有的话还有研究类型、效应量（「效果有多大」的数字）和它的区间、样本量、参考文献 |
| OpenAlex（一个免费公开的论文库） | 论文分在哪一类、每一类有多少篇、最常被引用的几篇。**它不给效果的数字** |
| 编辑的决定 | 哪个标签对应哪个主题、哪些标签算数 |

**② 贴标签。** 作者随便写的标签先「洗干净」：`#CBT-I`、`cbt-i`、`ＣＢＴ－Ｉ` 都变成同一个 `cbt i`。
不翻译、不合并近义词：「焦虑」和「anxiety」是两个标签。然后编辑把标签对到公开论文库的主题；机器按名字对的，会写「自动匹配，未经确认」。

**③ 算数。** 先检查每篇文章的数字（区间写反了、方向自相矛盾的都会被拦下，告诉作者）。再去公开论文库问这个主题有多少篇。百分比只用说清楚的分母，还带一个「大概在这一段」的范围（Wilson 区间）。

**④ 出图：证据阶梯。** 从最好的图往下找，第一种数据够用的就是它：

| 论文里有 | 画成 | 意思 |
|---|---|---|
| 效果的数字 + 它的范围（95% 置信区间） | 森林图 | 每篇一条线；够 5 篇、条件一致，还能画一个「合起来」的菱形 |
| 只有效果的数字 | 点估计图 | 只画点，不画范围，不合起来 |
| 方向 + 精确 p 值 + 人数 | 信天翁图 | 从 p 值和人数看效果大概多大 |
| 只有方向 | 效应方向图 | 数一数各偏向哪边 |
| 什么都没有，或只说「显著」 | 证据与缺口图 | 只回答：有没有研究、多少、什么类型 |

另外，数篇数的图（条形图、饼图、时间线……共 14 种）按数字的「形状」判断能不能画。每种图回答什么，见 [docs/charts.md](docs/charts.md)。

最后一步，引擎把结果变成「拿来就能画」的东西：中英文字、百分比、范围、图下的小字和出处都算好。网页或 App 只管排版。

</details>

<details>
<summary><b>展开：大家一起贴标签（公开标注平台）与「做同一件事的研究」</b></summary>

- **公开标注平台**（[SMT](https://sairaisaika.github.io/scholar-meta-tags/)）：任何人用 GitHub 账号，就能给公开论文点 ✓ / ✗ / ？、加标签、从原文抄一行数字。
  别人再「盲抄」一遍（不看第一个人的答案，自己抄），两人一致，数字才算数。机器也可以给建议，但永远不算票。
- 平台把结果发成一份公开文件（CC0，谁都能用）。你的网站定时去拉：`refreshCommunityExport` 拉（拉坏了就保留上一份），`mergeCommunityRecords` 并进图里。作品很多时可以换成按分片存（`refreshCommunityShards`）。接法见 [接入指南第 9 节](docs/integration.md)。
- **做同一件事的研究**：标签按「研究的谁 / 用了什么 / 和什么比 / 量了什么」分组，`alignStudyFrames` 据此找出在做同一件事的论文，分成核心、相近、相关三圈。只帮你找论文，**不把它们的数字合起来**。接法见 [接入指南第 10 节](docs/integration.md)，想法见 Wiki [研究框架](docs/wiki/Study-frames.md)。

</details>

<details>
<summary><b>展开：五个入口</b></summary>

| 入口 | 在哪跑 | 做什么 |
|---|---|---|
| `scholar-meta` | 哪里都行 | 规则、标签、检查数据、标签账本、设置、把结果变成能画的东西、中英文字 |
| `scholar-meta/client` | 浏览器 · 手机 | 去问你自己网站的接口（`createEvidenceResultClient` 还会告诉你失败的原因，见 [客户端诊断](docs/wiki/Client-diagnostics.md)） |
| `scholar-meta/service` | 服务端 | 把文章、绑定、缓存、外部论文库串起来 |
| `scholar-meta/http` | 服务端 | 一个现成的网址处理器，四个读取的路径 |
| `scholar-meta/openalex` | 服务端 | 去 OpenAlex 取主题、篇数、示例论文；带每日额度 |

</details>

## 给接入方的约定

改其中任何一条，都先在 CHANGELOG 说明。

| 约定 | 内容 |
|---|---|
| 契约只做加法 | 破坏性改动只随次版本号发生，写在 CHANGELOG 的「破坏性（BREAKING）」一节 |
| `src/` 零依赖、零 IO | 出网只在 `openalex.ts` 与 `client.ts`，`fetch` 都可注入；不引 `node:*`、`process`；较严的编译选项下也能编译（`pnpm typecheck:src`） |
| 兄弟按篇数排 | 缩放包的兄弟按 `works_count` 从多到少，没有篇数的排最后，篇数相同按 id。服务层下发前统一排，自己实现的外部源不用先排好 |
| 筛选不动出处 | `applyEvidenceFilters` 只看站内时，`sources` 原样保留 |
| 成本口径 | 下面「额度」里的成本数字变了，CHANGELOG 写明 |

<details>
<summary><b>展开：额度、隐私与已知限制</b></summary>

- **只在服务端问外面的论文库**：浏览器直接去问，会把「谁在关心什么」连同 IP 交出去。浏览器用的代码里没有出网的部分（有检查拦着）。
- **防滥用**：默认只为公开文章里出现过的标签去问；`dailyCreditBudget` 封住每天最多花多少。
- **成本**（2026-09-28 实测）：自动补全与主题 0 credit；上级三级实体与任何列表各 1 credit（翻页每页 1）；标签页第一次打开约 2 credit；一个节点的全部计数约 17 credit。
- **限制**：外部论文库现在只有 OpenAlex；它不给效果的数字，所以森林图要靠网站作者自己填；「这一类的论文都发在哪些期刊」只在示例里数。
- **实测**：每一种请求的样子都有 `live` 工作流对真实接口核对；本机 `OPENALEX_LIVE=1 pnpm jest test/openalex.live.test.ts`。

</details>

## 想了解更多

- [共享 Wiki](docs/wiki/Home.md)：现在做到哪、还剩什么、每一轮的计划与证据、改代码从哪里入手（SMV 与 SMT 共用）。怎么用看下面五篇。
- [接入指南](docs/integration.md) · [标签方法](docs/tags.md) · [打标签与账本](docs/tagging.md) · [架构](docs/architecture.md) · [图种](docs/charts.md)
- 想改代码：从 [工程入口](docs/wiki/Engineering-entry.md) 开始；规矩见 [贡献规则](CONTRIBUTING.md)。

## 开发

```bash
pnpm install
pnpm check      # 全部检查：类型 · 边界 · 私有词 · 测试 · 打包 · 演示页
pnpm demo       # 只构建演示页：demo/dist/index.html，浏览器直接打开
```

## 许可

代码用 [MIT](LICENSE)。OpenAlex 的数据是 CC0；网站自己文章的许可由网站写明，图下逐条印出。
