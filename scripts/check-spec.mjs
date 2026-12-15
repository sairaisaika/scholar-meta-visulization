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
//   · 标记是一行注释 `// @spec 编号[, 编号…]`，写在测试（it / test / describe / check）的上一行；写得不成形、下面不是测试，都报；
//   · `@已实现` 的场景至少被一个在跑的测试引用（.todo、.skip 不算）；`@计划` 的场景只能被没在跑的测试引用；
//   · 测试里引用的编号必须存在。
// 这道闸只查「对得上」，不查测试是否真的验证了场景说的行为——那要靠评审。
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
const startsWithAny = (line, words) => words.some((w) => line === w || line.startsWith(`${w} `) || line.startsWith(`${w}\u3000`))
const STEP_WORDS = [...GIVEN, ...WHEN, ...THEN, ...AND].join(' / ')
/** 读文本：去掉 BOM、换行统一成 \n（Windows 上自动换行转换过的检出也读成一样的内容） */
const readText = (p) => readFileSync(p, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')

function readConfig() {
  if (!existsSync(configPath)) { problem('spec/spec.config.json', '没有这个文件'); return null }
  let cfg
  try { cfg = JSON.parse(readText(configPath)) } catch { problem('spec/spec.config.json', '不是合法的 JSON'); return null }
  if (typeof cfg.prefix !== 'string' || !/^[A-Z]{2,8}$/.test(cfg.prefix)) { problem('spec/spec.config.json', 'prefix 要是 2–8 个大写字母'); return null }
  if (!Array.isArray(cfg.tests) || cfg.tests.length === 0 || cfg.tests.some((t) => typeof t?.dir !== 'string' || typeof t?.match !== 'string')) {
    problem('spec/spec.config.json', 'tests 要是 [{ "dir": 目录, "match": 文件名的正则 }]'); return null
  }
  for (const t of cfg.tests) {
    try { new RegExp(t.match) } catch { problem('spec/spec.config.json', `match 不是合法的正则：${t.match}`); return null }
    if (t.kind !== undefined && t.kind !== 'test' && t.kind !== 'gate') { problem('spec/spec.config.json', 'kind 只能是 "test"（缺省）或 "gate"（闸脚本：标记不必写在测试上面）'); return null }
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
  const lines = readText(file).split('\n')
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
    const dangling = () => { if (pendingTags.length > 0) problem(`${where}:${i + 1}`, `标签 ${pendingTags.join(' ')} 下面不是场景（标签只能写在「场景:」的上一行）`); pendingTags = [] }
    if (feature) { if (title !== null) problem(`${where}:${i + 1}`, '一个文件只写一个「功能」'); title = feature[1].trim(); dangling(); return }
    if (/^(规则|背景)\s*[:：]/.test(line)) { close(); dangling(); return }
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
      if (kind === null && !line.startsWith('|') && !line.startsWith('例子')) {
        problem(`${where}:${i + 1}`, startsWithAny(line, AND)
          ? `场景的第一步不能是接续词（前面要先有 假如 / 当 / 那么）：${line.slice(0, 40)}`
          : `场景里这一行不是步骤（要以 ${STEP_WORDS} 开头，后面空一格；不支持说明文字与文档字符串）：${line.slice(0, 40)}`)
      }
      if (kind) { current.steps.push({ kind, text: line }); lastKind = kind }
    }
  })
  close()
  if (pendingTags.length > 0) problem(where, `文件末尾的标签 ${pendingTags.join(' ')} 下面没有场景`)
  if (title === null) problem(where, '没有「功能:」一行')
  return { file: where, area, title: title ?? area, scenarios }
}

/**
 * 测试文件里的标记：一行注释 `// @spec A, B`（`#`、`*` 开头的注释也行）。编号要是本仓前缀的，别的前缀算写错；
 * 注释行里出现了 @spec 字样（不分大小写）却不是这个写法，也算写错——宁可报，不悄悄忽略。
 * kind 是 test 时，标记下面最近的一行代码必须是测试（it / test / describe / check），中间只能隔注释与空行，
 * 而且隔着的注释里不能有被注释掉的测试；那个测试是 `.todo(`、`.skip(`、`xit(`，或同一行的选项里写了 skip / todo，就算没在跑。
 * kind 是 gate（闸脚本）时不看下面是什么：整个脚本就是那道检查。
 * 看不出来的：外层 describe 被跳过、标记写在多行字符串或整段块注释里、测试是循环生成的——见 spec/README.md 的「不查」。
 */
function readMarkers(file, prefix, kind) {
  const one = `${prefix}-[A-Z]+-\\d{3}`
  const marker = /^\s*(?:\/\/+|#+|\/\*+|\*)\s*@spec\b(.*)$/
  const lookalike = /^\s*(?:\/\/+|#+|\/\*+|\*).*@spec/i
  const deadTest = /^(?:\/\/+|\/\*+|\*)\s*(?:await\s+)?(?:it|test|describe|check|fit|fdescribe|xit|xtest|xdescribe)\s*[.(]/
  const list = new RegExp(`^\\s+(${one}(?:\\s*[,，]\\s*${one})*)\\s*(?:\\*\\/)?\\s*$`)
  const comment = (t) => t === '' || t.startsWith('//') || t.startsWith('#') || t.startsWith('*') || t.startsWith('/*')
  const where = rel(file)
  const lines = readText(file).split('\n')
  const out = []
  lines.forEach((raw, i) => {
    const m = marker.exec(raw)
    const at = `${where}:${i + 1}`
    if (!m) {
      if (lookalike.test(raw)) problem(at, `标记写得不对（标记词是小写的 @spec，紧跟在注释符后面）：${raw.trim().slice(0, 60)}`)
      return
    }
    const ids = list.exec(m[1])
    if (!ids) { problem(at, `标记写得不对（要写成「@spec ${prefix}-<域>-<三位数>」，多个用逗号隔开）：${raw.trim().slice(0, 60)}`); return }
    let idle = false
    if (kind !== 'gate') {
      const rest = lines.slice(i + 1)
      const gap = rest.findIndex((l) => !comment(l.trim()))
      const next = gap === -1 ? '' : rest[gap].trim()
      const dead = rest.slice(0, gap === -1 ? rest.length : gap).find((l) => deadTest.test(l.trim()))
      if (dead) { problem(at, `标记下面的测试被注释掉了：${dead.trim().slice(0, 40)}`); return }
      if (!/^(?:await\s+)?(?:it|test|describe|check|fit|fdescribe|xit|xtest|xdescribe)\b/.test(next)) { problem(at, `标记下面不是测试（it / test / describe / check）：${next.slice(0, 40) || '文件到头了'}`); return }
      idle = /^(?:xit|xtest|xdescribe)\b/.test(next) || /^[\w.]*\.(?:todo|skip)\b/.test(next) || /[{,]\s*(?:skip|todo)\s*:\s*(?!\s|false\b)/.test(next)
    }
    for (const id of ids[1].split(/\s*[,，]\s*/)) out.push({ id, file: where, line: i + 1, todo: idle })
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
  for (const t of cfg.tests) if (!existsSync(join(root, t.dir))) problem('spec/spec.config.json', `没有这个目录：${t.dir}`)
  const groups = cfg.tests.map((t) => ({ kind: t.kind ?? 'test', files: listFiles(join(root, t.dir), new RegExp(t.match)) }))
  const testFiles = groups.flatMap((g) => g.files)
  const markers = groups.flatMap((g) => g.files.flatMap((f) => readMarkers(f, cfg.prefix, g.kind)))
  const known = new Map(scenarios.filter((s) => s.id).map((s) => [s.id, s]))
  for (const m of markers) {
    const s = known.get(m.id)
    if (!s) { problem(`${m.file}:${m.line}`, `测试引用了不存在的场景 ${m.id}`); continue }
    if (s.status === '计划' && !m.todo) problem(`${m.file}:${m.line}`, `场景 ${m.id} 还标着 @计划，却已经有测试在跑——实现了就把状态改成 @已实现（在跑的测试与状态要在同一次改动里改）`)
    if (s.status === '已实现' && m.todo) problem(`${m.file}:${m.line}`, `场景 ${m.id} 标着 @已实现，引用它的测试却没在跑（.todo 或 .skip）——把这个测试跑起来或去掉这处标记；一个在跑的都没有，就把状态改回 @计划`)
  }
  for (const s of scenarios) {
    if (s.id && s.status === '已实现' && !markers.some((m) => m.id === s.id && !m.todo)) problem(`${s.file}:${s.line}`, `场景 ${s.id}「${s.title}」标着 @已实现，但没有任何在跑的测试用 @spec 引用它`)
  }
  const tracePath = join(specDir, 'TRACE.md')
  const text = trace(features, markers, testFiles)
  if (write) writeFileSync(tracePath, text, 'utf8')
  else if (!existsSync(tracePath) || readText(tracePath) !== text) problem('spec/TRACE.md', '不是当前的——跑 node scripts/check-spec.mjs --write 重新生成')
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
