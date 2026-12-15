#!/usr/bin/env node
// 规格追溯闸：spec/*.feature 里的每个场景 ↔ 测试里的 `@spec <编号>` 标记，两边对不上就失败。
//
// 用法：node scripts/check-spec.mjs [--write] [--root <目录>]
//   缺省：检查场景的形状、编号、状态与测试标记，并核对 spec/TRACE.md 是当前的；有问题退出码 1。
//   --write：重新生成 spec/TRACE.md（追溯表）。
//
// 规矩（详见 spec/README.md）：
//   · 场景文件是 `# language: zh-CN` 的 Gherkin；每个场景恰好一个编号标签 `@<前缀>-<域>-<三位数>`，恰好一个状态标签 `@已实现` 或 `@计划`；
//   · 域要与文件名一致（quorum.feature ↔ @SMV-QUORUM-001）；每个场景至少一个「当」和一个「那么」；
//   · `@已实现` 的场景至少被一个测试标记引用；`@计划` 的场景只能被 `.todo(` 引用（真有测试在跑就该改状态）；
//   · 测试里引用的编号必须存在。
// 这道闸只查「对得上」，不查测试是否真的验证了场景说的行为——那要靠评审。
// 本文件在引擎仓与平台仓各一份、内容相同；差别只在 spec/spec.config.json。
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const args = process.argv.slice(2)
const argValue = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined }
const root = resolve(argValue('--root') ?? process.cwd())
const write = args.includes('--write')
const specDir = join(root, 'spec')
const configPath = join(specDir, 'spec.config.json')

const problems = []
const problem = (where, message) => problems.push(`${where}：${message}`)
const rel = (p) => relative(root, p).split(sep).join('/')

const STATUSES = ['已实现', '计划']
const GIVEN = ['假如', '假设', '假定']
const WHEN = ['当']
const THEN = ['那么']
const AND = ['而且', '并且', '同时', '但是']
const startsWithAny = (line, words) => words.some((w) => line.startsWith(w))

function readConfig() {
  if (!existsSync(configPath)) { problem('spec/spec.config.json', '没有这个文件'); return null }
  let cfg
  try { cfg = JSON.parse(readFileSync(configPath, 'utf8')) } catch { problem('spec/spec.config.json', '不是合法的 JSON'); return null }
  if (typeof cfg.prefix !== 'string' || !/^[A-Z]{2,8}$/.test(cfg.prefix)) { problem('spec/spec.config.json', 'prefix 要是 2–8 个大写字母'); return null }
  if (!Array.isArray(cfg.tests) || cfg.tests.length === 0 || cfg.tests.some((t) => typeof t?.dir !== 'string' || typeof t?.match !== 'string')) {
    problem('spec/spec.config.json', 'tests 要是 [{ "dir": 目录, "match": 文件名的正则 }]'); return null
  }
  return cfg
}

function listFiles(dir, match) {
  if (!existsSync(dir)) return []
  const out = []
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) { if (name !== 'node_modules' && !name.startsWith('.')) out.push(...listFiles(p, match)) } else if (match.test(name)) out.push(p)
  }
  return out
}

/** 一个 .feature 文件 → { title, scenarios[] }；形状问题直接记进 problems */
function parseFeature(file, prefix) {
  const where = rel(file)
  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  const area = file.split(sep).pop().replace(/\.feature$/, '')
  if ((lines[0] ?? '').trim() !== '# language: zh-CN') problem(where, '第一行要是「# language: zh-CN」')
  let title = null
  let pendingTags = []
  let current = null
  const scenarios = []
  const close = () => {
    if (!current) return
    const at = `${where}:${current.line}`
    if (!current.steps.some((s) => s.kind === 'when')) problem(at, `场景「${current.title}」没有「当」`)
    if (!current.steps.some((s) => s.kind === 'then')) problem(at, `场景「${current.title}」没有「那么」`)
    scenarios.push(current)
    current = null
  }
  let lastKind = null
  lines.forEach((raw, i) => {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) return
    if (line.startsWith('@')) { pendingTags.push(...line.split(/\s+/).filter(Boolean)); return }
    const feature = /^功能\s*[:：]\s*(.+)$/.exec(line)
    if (feature) { if (title !== null) problem(`${where}:${i + 1}`, '一个文件只写一个「功能」'); title = feature[1].trim(); pendingTags = []; return }
    if (/^(规则|背景)\s*[:：]/.test(line)) { close(); pendingTags = []; return }
    const scenario = /^(场景|场景大纲)\s*[:：]\s*(.+)$/.exec(line)
    if (scenario) {
      close()
      const at = `${where}:${i + 1}`
      const ids = pendingTags.filter((t) => new RegExp(`^@${prefix}-[A-Z]+-\\d{3}$`).test(t)).map((t) => t.slice(1))
      const statuses = pendingTags.filter((t) => STATUSES.includes(t.slice(1))).map((t) => t.slice(1))
      const unknown = pendingTags.filter((t) => !ids.includes(t.slice(1)) && !statuses.includes(t.slice(1)))
      if (ids.length !== 1) problem(at, `场景「${scenario[2].trim()}」要恰好一个编号标签（@${prefix}-<域>-<三位数>），现在有 ${ids.length} 个`)
      if (statuses.length !== 1) problem(at, `场景「${scenario[2].trim()}」要恰好一个状态标签（@已实现 或 @计划），现在有 ${statuses.length} 个`)
      if (unknown.length > 0) problem(at, `不认识的标签：${unknown.join(' ')}`)
      const id = ids[0] ?? null
      if (id && id.split('-')[1].toLowerCase() !== area.toLowerCase().replace(/[^a-z]/g, '')) problem(at, `编号 ${id} 的域与文件名 ${area}.feature 对不上`)
      current = { id, status: statuses[0] ?? null, title: scenario[2].trim(), file: where, line: i + 1, steps: [] }
      pendingTags = []
      lastKind = null
      return
    }
    if (current) {
      let kind = null
      if (startsWithAny(line, GIVEN)) kind = 'given'
      else if (startsWithAny(line, WHEN)) kind = 'when'
      else if (startsWithAny(line, THEN)) kind = 'then'
      else if (startsWithAny(line, AND)) kind = lastKind
      if (kind === null && !line.startsWith('|') && !line.startsWith('例子') && !line.startsWith('"""')) {
        problem(`${where}:${i + 1}`, `场景里这一行不是步骤（要以 假如 / 当 / 那么 / 而且 / 并且 / 但是 开头）：${line.slice(0, 40)}`)
      }
      if (kind) { current.steps.push({ kind, text: line }); lastKind = kind }
    }
  })
  close()
  if (title === null) problem(where, '没有「功能:」一行')
  return { file: where, area, title: title ?? area, scenarios }
}

/** 测试文件里的 `@spec A, B` 标记（只认本仓前缀的编号）；标记后面最近的一行代码是 `.todo(` 就算待办 */
function readMarkers(file, prefix) {
  const one = `${prefix}-[A-Z]+-\\d{3}`
  const pattern = new RegExp(`@spec\\s+(${one}(?:\\s*[,，]\\s*${one})*)`)
  const where = rel(file)
  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  const out = []
  lines.forEach((raw, i) => {
    const m = pattern.exec(raw)
    if (!m) return
    let todo = false
    for (let j = i; j < Math.min(lines.length, i + 6); j++) {
      const code = j === i ? raw.slice(0, m.index) : lines[j]
      const t = code.trim()
      if (t === '' || t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue
      todo = /\.todo\s*\(/.test(code)
      break
    }
    for (const id of m[1].split(/\s*[,，]\s*/)) out.push({ id, file: where, line: i + 1, todo })
  })
  return out
}

function trace(features, markers, testFiles) {
  const byId = new Map()
  for (const m of markers) byId.set(m.id, [...(byId.get(m.id) ?? []), m])
  const out = []
  out.push('# 规格追溯表', '')
  out.push('由 `node scripts/check-spec.mjs --write` 生成，不要手改。每个场景对到哪些测试文件；「计划」是已定要做、还没有实现的行为。', '')
  const all = features.flatMap((f) => f.scenarios)
  const done = all.filter((s) => s.status === '已实现').length
  out.push(`场景 ${all.length} 个：已实现 ${done}，计划 ${all.length - done}。`, '')
  for (const f of features) {
    out.push(`## ${f.title}（\`${f.file}\`）`, '')
    out.push('| 编号 | 场景 | 状态 | 测试 |', '|---|---|---|---|')
    for (const s of f.scenarios) {
      const refs = byId.get(s.id) ?? []
      const files = [...new Set(refs.map((r) => r.file))].sort().map((file) => {
        const n = refs.filter((r) => r.file === file).length
        const todo = refs.filter((r) => r.file === file).every((r) => r.todo)
        return `\`${file}\`${n > 1 ? ` ×${n}` : ''}${todo ? '（待办）' : ''}`
      })
      out.push(`| ${s.id ?? '—'} | ${s.title.replace(/\|/g, '\\|')} | ${s.status ?? '—'} | ${files.join('、') || '—'} |`)
    }
    out.push('')
  }
  const marked = new Set(markers.map((m) => m.file))
  const bare = testFiles.map(rel).filter((f) => !marked.has(f))
  out.push('## 还没挂到任何场景的测试文件', '')
  out.push(bare.length === 0 ? '没有。' : `这些文件里的测试照常在跑，只是还没有对应的场景（${bare.length} 个）——补场景时从这里挑：`, '')
  for (const f of bare) out.push(`- \`${f}\``)
  if (bare.length > 0) out.push('')
  return out.join('\n').replace(/\n+$/, '\n')
}

const cfg = readConfig()
if (cfg) {
  const featureFiles = listFiles(specDir, /\.feature$/)
  if (featureFiles.length === 0) problem('spec/', '没有任何 .feature 文件')
  const features = featureFiles.map((f) => parseFeature(f, cfg.prefix))
  const scenarios = features.flatMap((f) => f.scenarios)
  const seen = new Map()
  for (const s of scenarios) {
    if (!s.id) continue
    if (seen.has(s.id)) problem(`${s.file}:${s.line}`, `编号 ${s.id} 重复（另一处在 ${seen.get(s.id)}）`)
    else seen.set(s.id, `${s.file}:${s.line}`)
  }
  const testFiles = cfg.tests.flatMap((t) => listFiles(join(root, t.dir), new RegExp(t.match)))
  const markers = testFiles.flatMap((f) => readMarkers(f, cfg.prefix))
  const known = new Map(scenarios.filter((s) => s.id).map((s) => [s.id, s]))
  for (const m of markers) {
    const s = known.get(m.id)
    if (!s) { problem(`${m.file}:${m.line}`, `测试引用了不存在的场景 ${m.id}`); continue }
    if (s.status === '计划' && !m.todo) problem(`${m.file}:${m.line}`, `场景 ${m.id} 还标着 @计划，却已经有测试在跑——实现了就把状态改成 @已实现`)
    if (s.status === '已实现' && m.todo) problem(`${m.file}:${m.line}`, `场景 ${m.id} 标着 @已实现，引用它的却是 .todo——要么补上测试，要么把状态改回 @计划`)
  }
  for (const s of scenarios) {
    if (s.id && s.status === '已实现' && !markers.some((m) => m.id === s.id && !m.todo)) problem(`${s.file}:${s.line}`, `场景 ${s.id}「${s.title}」标着 @已实现，但没有任何测试用 @spec 引用它`)
  }
  const tracePath = join(specDir, 'TRACE.md')
  const text = trace(features, markers, testFiles)
  if (write) writeFileSync(tracePath, text, 'utf8')
  else if (!existsSync(tracePath) || readFileSync(tracePath, 'utf8') !== text) problem('spec/TRACE.md', '不是当前的——跑 node scripts/check-spec.mjs --write 重新生成')
  if (problems.length === 0) {
    const done = scenarios.filter((s) => s.status === '已实现').length
    console.log(`✅ 规格追溯：${scenarios.length} 个场景（已实现 ${done}，计划 ${scenarios.length - done}），${markers.length} 处测试标记，${features.length} 个功能文件`)
  }
}
if (problems.length > 0) {
  console.error(`❌ 规格追溯闸：${problems.length} 个问题`)
  for (const p of problems) console.error(`  ${p}`)
  process.exit(1)
}
