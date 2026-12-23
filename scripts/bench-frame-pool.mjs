#!/usr/bin/env node
// 整池对齐的实测脚本——**一次本机实测，不是容量承诺**；不进 `pnpm check`，数字随机器、Node 版本与数据形状而变。
//
// 比的是同一个合成池走两条路各花多少，并逐篇核对两边的输出逐字相同：
//   · 逐篇：对池里每一篇调一次 `alignStudyFrames(那一篇, 池, 词表, 参数)`；
//   · 整池：调一次 `alignStudyFramePool(池, 词表, 参数)`。
//
// 合成数据（全部确定性，同一个篇数每次生成同一份）：
//   · 词表 4 个分面各 60 个概念，后 50 个各挂在前 10 个之一下面（有上位）；
//   · 每篇带一个人人都有的概念；每个分面有六成的可能带一个概念（偏向编号小的，频率是长尾）；再带 0–3 个词表外的自由标签（300 个里抽）；
//   · 每篇 1 个主题（40 个里抽），三成的题名写着随机对照试验。
// 不出网。
//
// 用法：pnpm build && node scripts/bench-frame-pool.mjs [--works 800]
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const entry = join(root, 'dist', 'index.js')
if (!existsSync(entry)) { console.error('没有 dist/：先跑 pnpm build'); process.exit(1) }
const { alignStudyFramePool, alignStudyFrames, studyFrameOf } = await import(pathToFileURL(entry).href)

const at = process.argv.indexOf('--works')
const N = at >= 0 ? Number(process.argv[at + 1]) : 800
if (!Number.isInteger(N) || N < 1) { console.error('--works 要一个正整数'); process.exit(1) }

// xorshift32：固定种子的伪随机
let s = 12345
const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 }
const facets = ['population', 'intervention', 'comparison', 'outcome']
const concepts = facets.flatMap((f) => Array.from({ length: 60 }, (_, i) => ({
  id: `c:${f}/${i}`, facet: f, label: { en: `${f} ${i}` }, aliases: [], broader: i >= 10 ? [`c:${f}/${i % 10}`] : [], status: 'active',
})))
const frames = Array.from({ length: N }, (_, i) => {
  const tags = ['population 0']
  for (const f of facets) if (rnd() < 0.6) tags.push(`${f} ${Math.floor(rnd() * rnd() * 60)}`)
  for (let j = 0; j < 3; j++) if (rnd() < 0.5) tags.push(`free ${Math.floor(rnd() * 300)}`)
  return studyFrameOf({
    work_id: `doi:${i}`, tags: tags.map((label) => ({ label, source: 'model' })), year: 2000 + Math.floor(rnd() * 20),
    topic_ids: [`T${Math.floor(rnd() * 40)}`], title: rnd() < 0.3 ? 'A randomized controlled trial' : null,
  }, concepts)
})

const opts = { limit: 12 }
let t = performance.now()
const pooled = alignStudyFramePool(frames, concepts, opts)
const poolMs = performance.now() - t
t = performance.now()
const perSeed = frames.map((f) => alignStudyFrames(f, frames, concepts, opts))
const seedMs = performance.now() - t
let different = 0
for (let i = 0; i < N; i++) if (JSON.stringify(perSeed[i]) !== JSON.stringify(pooled[i])) different++

console.log(`篇数 ${N}；逐篇 ${seedMs.toFixed(0)} 毫秒；整池 ${poolMs.toFixed(0)} 毫秒；快 ${(seedMs / poolMs).toFixed(1)} 倍；输出不同的篇数 ${different}`)
if (different > 0) process.exit(1)
