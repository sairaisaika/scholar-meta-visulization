<div align="center">

# scholar-meta

**Draw what the data can honestly support. No more, and nothing hidden.**

A small toolkit that turns a pile of research papers into honest charts.

[![check](https://github.com/sairaisaika/scholar-meta-visulization/actions/workflows/check.yml/badge.svg)](https://github.com/sairaisaika/scholar-meta-visulization/actions/workflows/check.yml)
![license](https://img.shields.io/badge/license-MIT-blue)
![node](https://img.shields.io/badge/node-%E2%89%A520-339933)
![types](https://img.shields.io/badge/TypeScript-strict-3178c6)

[中文](README.md) · English · [Live demo](https://sairaisaika.github.io/scholar-meta-visulization/) · [Public tagging platform](https://sairaisaika.github.io/scholar-meta-tags/)

</div>

---

## What it does

Say you want to know: "Does this treatment actually work?"

There are lots of papers. Some give exact numbers. Some only say "it worked" or "it didn't". Some don't say clearly at all.
Squeezing them all into one pretty chart is an easy way to mislead people.

scholar-meta does three things:

1. **Looks at what data each paper really has.** Numbers if there are numbers, just the direction if that is all there is.
2. **Picks an honest chart.** If the data is good enough, it draws a forest plot (one line per study: its result and its rough range). If not, it steps down to a simpler chart and says what is missing.
3. **Shows where every number came from.** Source, who said it, how many papers: it is all printed under the chart.

## Try it

**[Open the demo →](https://sairaisaika.github.io/scholar-meta-visulization/)** Nothing to install; it runs in your browser. The data is made up and the page makes no network requests.

[![Demo: a forest plot of six fictional trials](.github/images/demo-en.png)](https://sairaisaika.github.io/scholar-meta-visulization/)

## Three pieces that work together

| Name | What it is | Think of it as |
|---|---|---|
| **scholar-meta** (this repo, "SMV") | The engine: decides which chart is possible, does the maths, writes the text | The cook: makes a meal from whatever ingredients arrive |
| **[scholar-meta-tags](https://github.com/sairaisaika/scholar-meta-tags)** ("SMT") | The public tagging platform: people with a GitHub account tag papers, vote and copy numbers | The market: everyone sorts and labels the ingredients together |
| **Your website** | Where articles live and readers see the charts | The restaurant: serves the meal |

A site can use its own articles, the platform's public data, or both.

## Install and use

```bash
# The prebuilt package is attached to every GitHub release (npm and yarn take the same link)
pnpm add https://github.com/sairaisaika/scholar-meta-visulization/releases/download/v0.6.15/scholar-meta-0.6.15.tgz
```

Start with a minimal example that needs no guessing: no network, no database. Save it to a file, run it, and you get a first result.

```js
// first.mjs — save under this name, then: node first.mjs
import { presentEvidenceMap } from 'scholar-meta'
import { createEvidenceService, createMemoryOnsiteSource } from 'scholar-meta/service'
import { createEvidenceHandler } from 'scholar-meta/http'
import { createEvidenceClient } from 'scholar-meta/client'

async function main() {
  // Server: articles → service → read endpoint. One made-up in-memory article here; a real site plugs in its own article query
  const evidence = createEvidenceService({
    onsite: createMemoryOnsiteSource([
      { id: 'demo-1', title: 'Example study', tags: ['sleep'], study_design: 'rct', direction: 'favours' },
    ]),
  })
  const handler = createEvidenceHandler(evidence, { basePath: '/api/evidence' })

  // Front end: fetch → turn into something drawable. No HTTP server is running here, so requests go straight to the handler above;
  // on a real site where the endpoint is same-origin, createEvidenceClient() takes no arguments
  const api = createEvidenceClient({
    baseUrl: 'https://example.invalid/api/evidence',
    fetch: (url, init) => handler(new Request(url, init)),
  })
  const map = await api.getTagMap('sleep')
  const view = map ? presentEvidenceMap(map, { locale: 'en' }) : null   // null = not fetched this time; don't draw an empty chart
  console.log(view ? view.title : 'not fetched this time')
  console.log(view ? view.view.title : '')
}
main()
```

In a CommonJS (`require`) project, replace the four `import` lines with the four lines below, change nothing else, save as `first.cjs` and run `node first.cjs`:

```js
// first.cjs — only these four lines differ
const { presentEvidenceMap } = require('scholar-meta')
const { createEvidenceService, createMemoryOnsiteSource } = require('scholar-meta/service')
const { createEvidenceHandler } = require('scholar-meta/http')
const { createEvidenceClient } = require('scholar-meta/client')
```

Either way it prints two lines: the view's title, and the level of chart this one study can support (the example states only a direction and makes up no effect size, so it is the direction level).
The TypeScript version of the same example, with notes, is in [section 12 of the integration guide](docs/integration.md#12-不连外网的最小例子) (in Chinese).

Wiring it into a real site looks roughly like the two snippets below. They are **sketches and do not run as they are**: `db` stands for your own database, and the shape of each row `listArticles` must return is in
[section 1 of the integration guide](docs/integration.md#1-学术文章--onsitearticle); the front-end snippet needs the read endpoint on the same origin as the page (or a `baseUrl` passed to `createEvidenceClient`),
and run on its own without an HTTP server it only yields `null`.

```ts
// Server: one function wires everything, then mount one route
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
// Front end (web or mobile app): get data → turn it into something drawable → draw
import { createEvidenceClient } from 'scholar-meta/client'
import { presentEvidenceMap } from 'scholar-meta'

const map = await createEvidenceClient().getTagMap('ADHD')
const view = map ? presentEvidenceMap(map, { locale: 'en' }) : null   // null = not available right now; don't draw an empty chart
```

Step by step: the [integration guide](docs/integration.md) (in Chinese). Versions are on [Releases](https://github.com/sairaisaika/scholar-meta-visulization/releases); what changed is in the [CHANGELOG](CHANGELOG.md).

## The rules it keeps

- **Not enough data, no fancy chart.** Charts it cannot draw are not hidden: they are greyed out with what is missing.
- **"Couldn't ask" is not "nothing there".** If the outside database doesn't answer, the page says "not available this time", never "no studies".
- **Percentages need a denominator.** Under 30 papers, it shows counts only.
- **People decide.** Machines can suggest, but people overrule them; when people at the same level disagree with no clear majority, it is marked "disputed" and left out.
- **No counting "significant vs not"** (whether a result passed a statistics test). That kind of counting misleads, and gets worse the more studies there are.
- **Site articles and the outside index never share an axis.** Each states its own denominator and source.
- **The engine never rates how reliable a study is.** Editors or others pass ratings in, with who rated them; "not rated" is never treated as reliable. When combining, it also shows the result without the unreliable studies.
- **Optionally, "review first, then count"** (setting `onsite.reviewGate`). Unreviewed articles stay published, they just don't count yet, and the page says how many are waiting.

<details>
<summary><b>More: how it gets from data to a chart, step by step</b></summary>

Four steps: **get data → tag → count → choose a chart**.

```mermaid
flowchart LR
  subgraph site["Your site"]
    A["Articles<br/>tags · study type · numbers"]
    M["Your tagging model (optional)"]
    E["Editors<br/>confirm · decide"]
    UI["Web · mobile app"]
  end
  subgraph engine["scholar-meta"]
    I["Check the data"] --> T["Tidy the tags"]
    K["Tag ledger<br/>people overrule machines"] --> T
    T --> L["Choose a chart<br/>evidence ladder"]
    L --> P["Make it drawable<br/>text · intervals · sources"]
  end
  X[("OpenAlex<br/>open paper index")] --> L
  A --> I
  M --> K
  E --> K
  E --> T
  P --> UI
```

**① Get data.** Three sources:

| Source | Gives |
|---|---|
| Articles on your site | Title and tags; if available, study type, effect size ("how big the effect is") and its interval, sample size, references |
| OpenAlex (a free, open index of papers) | Which topic a paper is in, how many papers each topic has, the most-cited examples. **It gives no effect sizes** |
| Editors' decisions | Which tag matches which topic, which tags count |

**② Tag.** Free-text tags are cleaned first: `#CBT-I`, `cbt-i` and `ＣＢＴ－Ｉ` all become `cbt i`.
No translating and no merging of synonyms: "anxiety" and "焦虑" stay two tags. Editors then match a tag to a topic in the open index; a match a machine made by name says "automatic, not confirmed".

**③ Count.** Each article's numbers are checked first (a backwards interval or a direction that contradicts itself is stopped and the author is told). Then the open index is asked how many papers the topic has. Percentages use only a stated denominator and come with a "probably within this range" band (a Wilson interval).

**④ Choose a chart: the evidence ladder.** Start from the best chart and go down; the first one the data can support wins:

| The papers have | Chart | What it means |
|---|---|---|
| Effect size + its range (95% confidence interval) | Forest plot | One line per paper; with 5 or more that match, a pooled "diamond" too |
| Effect size only | Point-estimate plot | Points only: no ranges, no pooling |
| Direction + exact p value + number of people | Albatross plot | Reads roughly how big the effect is from p and N |
| Direction only | Effect-direction plot | Counts which way each study points |
| Nothing, or only "significant" | Evidence-and-gap map | Only answers: are there studies, how many, what type |

Counting charts (bar, pie, timeline… 14 kinds) are judged by the "shape" of the counts. What each chart answers: [docs/charts.md](docs/charts.md).

Last, the engine turns the result into something ready to draw: text in Chinese and English, percentages, ranges, the small print and sources. Your web page or app only lays it out.

</details>

<details>
<summary><b>More: tagging together (the public platform) and "studies of the same thing"</b></summary>

- **Public tagging platform** ([SMT](https://sairaisaika.github.io/scholar-meta-tags/)): anyone with a GitHub account can press ✓ / ✗ / ? on a paper's tags, add tags, or copy a row of numbers from the paper.
  Someone else then copies it again "blind" (without looking at the first answer). The number only counts when the two agree. Machines may suggest, but they never count as votes.
- The platform publishes the results as an open file (CC0, free for anyone). Your site fetches it on a timer: `refreshCommunityExport` fetches (a failed fetch keeps the previous copy), `mergeCommunityRecords` adds it to a chart. With many works, switch to shard storage (`refreshCommunityShards`). How: [integration guide §9](docs/integration.md).
- **Studies of the same thing**: tags are grouped into "who was studied / what was tried / compared with what / what was measured", and `alignStudyFrames` finds papers doing the same thing, in three rings: core, near and related. It only finds papers; it **never adds their numbers together**. How: [integration guide §10](docs/integration.md); the idea: Wiki [study frames](docs/wiki/Study-frames.md).

</details>

<details>
<summary><b>More: the five entry points</b></summary>

| Entry point | Runs in | Does |
|---|---|---|
| `scholar-meta` | anywhere | rules, tags, data checks, tag ledger, settings, drawable results, zh/en text |
| `scholar-meta/client` | browser · mobile | calls your own site's API (`createEvidenceResultClient` also tells you why a call failed; see [client diagnostics](docs/wiki/Client-diagnostics.md)) |
| `scholar-meta/service` | server | wires articles, bindings, cache and the outside index together |
| `scholar-meta/http` | server | a ready-made route handler with four read paths |
| `scholar-meta/openalex` | server | fetches topics, counts and example papers from OpenAlex, with a daily budget |

</details>

## Conventions integrators can rely on

Any change to these is announced in the CHANGELOG first.

| Convention | Detail |
|---|---|
| Additive contract | breaking changes only with a minor version bump, listed under "破坏性（BREAKING）" in the CHANGELOG |
| `src/` has no dependencies and no I/O | network calls only in `openalex.ts` and `client.ts`, both with injectable `fetch`; no `node:*`, no `process`; compiles under stricter compiler options (`pnpm typecheck:src`) |
| Siblings sorted by size | zoom-bundle siblings are ordered by `works_count`, largest first, missing counts last, ties broken by id. The service sorts them before returning, so a custom external source need not pre-sort |
| Filters keep sources | `applyEvidenceFilters` keeps `sources` unchanged when showing on-site records only |
| Cost figures | any change to the cost figures under "Quota" is noted in the CHANGELOG |

<details>
<summary><b>More: quota, privacy and known limits</b></summary>

- **Outside indexes are asked from the server only**: if a browser asked directly, it would reveal who cares about what, along with an IP. Browser code contains no network calls to outside services (a check enforces this).
- **Abuse guard**: by default only tags that appear in public articles are looked up; `dailyCreditBudget` caps daily spend.
- **Cost** (measured 2026-09-28): autocomplete and topic entities are free; upper-level entities and any list cost 1 credit (per page); a tag page costs about 2 credits cold; a node's full counts about 17.
- **Limits**: OpenAlex is the only outside index so far; it has no effect sizes, so forest plots rely on numbers site authors enter; "which journals a topic's papers appear in" is counted in the examples only.
- **Verified live**: every request shape is checked against the real API by the `live` workflow; locally `OPENALEX_LIVE=1 pnpm jest test/openalex.live.test.ts`.

</details>

## Learn more

- [Shared Wiki](docs/wiki/Home.md) (Chinese): where things stand, what is left, the plan and evidence for each round, and where to start when changing code (shared by SMV and SMT). For how to use the engine, read the five guides below.
- [Integration guide](docs/integration.md) · [Tag method](docs/tags.md) · [Tagging and the ledger](docs/tagging.md) · [Architecture](docs/architecture.md) · [Chart kinds](docs/charts.md) (all in Chinese)
- Changing the code: start at [engineering entry](docs/wiki/Engineering-entry.md); the rules are in [CONTRIBUTING](CONTRIBUTING.md).

## Development

```bash
pnpm install
pnpm check      # everything: types · boundaries · private terms · tests · package · demo
pnpm demo       # build the demo only: demo/dist/index.html, open it in a browser
```

## License

Code is [MIT](LICENSE). OpenAlex data is CC0; the license of a site's own articles is declared by the site and printed under each chart.
