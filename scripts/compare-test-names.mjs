// 用例全名只增不减：拆文件、搬测试时，拿「搬之前」录下的用例全名与现在的比，少一条就失败。
// 不进 pnpm check（要先有一份基线，而且要整套 jest 再跑一遍；登记在仓库地图的手动表里）。
//
// 用法：
//   node scripts/compare-test-names.mjs --write <文件>   跑一遍 jest，把用例全名写进文件（一行一个，排好序）
//   node scripts/compare-test-names.mjs <基线文件>       跑一遍 jest，与基线比；基线里有、现在没有的，逐条印出来，退出码 1
//
// 全名＝各层 describe 的名字加用例自己的名字，不含测试文件的路径——用例搬到别的文件不算少。
// 同名的用例按个数比（基线里有两条同名的，现在也得有两条）。多出来的只报个数，不算失败。
// 基线文件每行一个全名；行首的「test/x.test.ts › 」与行尾的「 [passed]」这类标注会先去掉，旧格式的基线照样能比。
// 用例名里不要带每次运行都变的东西（时刻、随机数）：那样的名字每次都对不上。
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

/** 跑一遍 jest，回全部用例的全名（含跳过与待办的），排好序 */
function currentNames() {
  const dir = mkdtempSync(join(tmpdir(), 'test-names-'))
  try {
    const out = join(dir, 'jest.json')
    const r = spawnSync(process.execPath, [require.resolve('jest/bin/jest'), '--json', `--outputFile=${out}`, '--silent'], { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28 })
    let report
    try { report = JSON.parse(readFileSync(out, 'utf8')) } catch { throw new Error(`jest 没有跑出结果：\n${r.stderr}`) }
    if (report.numFailedTests > 0 || report.numFailedTestSuites > 0) throw new Error(`jest 有失败的用例（${report.numFailedTests} 例、${report.numFailedTestSuites} 个文件）；先修好再比`)
    return report.testResults.flatMap((f) => f.assertionResults.map((a) => a.fullName)).sort()
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

const stripMarks = (line) => line.replace(/^test\/\S+ › /, '').replace(/ \[(?:passed|failed|pending|skipped|todo)\]$/, '')
const tally = (names) => names.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map())

function main(argv) {
  if (argv[0] === '--write' && argv[1]) {
    const names = currentNames()
    writeFileSync(resolve(argv[1]), `${names.join('\n')}\n`)
    console.log(`✅ 写了 ${names.length} 个用例全名到 ${argv[1]}`)
    return 0
  }
  if (!argv[0] || argv[0].startsWith('-')) {
    console.log('用法：node scripts/compare-test-names.mjs --write <文件> | <基线文件>')
    return 2
  }
  const before = tally(readFileSync(resolve(argv[0]), 'utf8').split('\n').filter((l) => l.trim()).map(stripMarks))
  const now = tally(currentNames())
  const gone = [...before].filter(([name, n]) => (now.get(name) ?? 0) < n)
  const added = [...now].reduce((sum, [name, n]) => sum + Math.max(0, n - (before.get(name) ?? 0)), 0)
  if (gone.length) {
    console.log(`❌ 基线里有、现在没有的用例 ${gone.length} 个：`)
    for (const [name, n] of gone) console.log(`  - ${name}${n > 1 ? `（基线 ${n} 条，现在 ${now.get(name) ?? 0} 条）` : ''}`)
    return 1
  }
  const total = [...before.values()].reduce((a, b) => a + b, 0)
  console.log(`✅ 基线的 ${total} 个用例全名都还在；现在多出 ${added} 个`)
  return 0
}

try { process.exit(main(process.argv.slice(2))) } catch (e) { console.log(`❌ ${e.message}`); process.exit(1) }
