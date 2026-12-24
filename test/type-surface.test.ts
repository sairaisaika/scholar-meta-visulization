/**
 * 类型面：五个入口导出的每个名字（值与类型都算）钉在快照里。
 * `test/api-surface.test.ts` 只看得见运行时的值；类型名多一个少一个、函数换了参数名、接口多了少了成员，要靠这里。
 * 一行＝名字 + 种类 + 一层文字（函数的参数名、接口与对象类型的成员名），更细的类型文字不印，等价的改写不该让它红。
 * 规则写在 `scripts/compare-surface.mjs`（搬文件时也用它比两个提交），这里只取它印出来的结果。
 * 快照变了＝公开接口变了：确认是有意的再 `pnpm jest -u test/type-surface.test.ts`，并在 CHANGELOG 写明。
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const repo = resolve(__dirname, '..')
const printed = spawnSync(process.execPath, [join(repo, 'scripts', 'compare-surface.mjs'), '--print'], { encoding: 'utf8', maxBuffer: 1 << 26 })
const surface = (printed.status === 0 ? JSON.parse(printed.stdout) : {}) as Record<string, string[]>

// @spec SMV-READABILITY-001
describe('类型面', () => {
  it('五个入口都读到了，而且与 package.json 的 exports 一致', () => {
    expect(printed.stderr).toBe('')
    const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as { name: string; exports: Record<string, string> }
    expect(Object.keys(surface)).toEqual(Object.keys(pkg.exports).map((k) => (k === '.' ? pkg.name : `${pkg.name}/${k.slice(2)}`)))
    expect(Object.keys(surface)).toHaveLength(5)
  })
  it.each(['scholar-meta', 'scholar-meta/openalex', 'scholar-meta/service', 'scholar-meta/http', 'scholar-meta/client'])('%s 导出的名字（值与类型）', (entry) => {
    const lines = surface[entry] ?? []
    expect(lines.length).toBeGreaterThan(0)
    // 每个名字都认得出种类；认不出的会印成「?」
    expect(lines.filter((l) => l.endsWith(': ?'))).toEqual([])
    expect(lines.join('\n')).toMatchSnapshot()
  })
  it('运行时导出的值都在类型面里', () => {
    for (const [entry, mod] of [['scholar-meta', 'index'], ['scholar-meta/openalex', 'openalex'], ['scholar-meta/service', 'service'], ['scholar-meta/http', 'http'], ['scholar-meta/client', 'client']]) {
      const names = new Set((surface[entry] ?? []).map((l) => l.slice(0, l.indexOf(':'))))
      expect(Object.keys(require(join(repo, 'src', mod))).filter((k) => !names.has(k))).toEqual([])
    }
  })
})
