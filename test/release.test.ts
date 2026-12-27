/**
 * 发版：CHANGELOG 里当前版本的一节能取出来当 release 说明（格式没被改坏），README 里的安装链接跟着版本走。
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { name: string; version: string }
const notes = (...args: string[]) => spawnSync('node', [join(root, 'scripts/release-notes.mjs'), ...args], { encoding: 'utf8' })
const asset = `https://github.com/sairaisaika/scholar-meta-visulization/releases/download/v${pkg.version}/${pkg.name}-${pkg.version}.tgz`

describe('发版', () => {
  // @spec SMV-API-009
  it('取出当前版本那一节（不带标题、不混进别的版本），末尾附安装命令', () => {
    const r = notes()
    expect(r.status).toBe(0)
    const [body] = r.stdout.split('\n---\n')
    expect(body.trim().length).toBeGreaterThan(50)
    expect(r.stdout).not.toMatch(/^## /m)
    expect(r.stdout).not.toContain('## 未发布')
    expect(r.stdout).toContain(`pnpm add ${asset}`)
  })
  // @spec SMV-API-009
  it('CHANGELOG 里没有的版本 ⇒ 失败并说明', () => {
    const r = notes('9.9.9')
    expect(r.status).not.toBe(0)
    expect(r.stderr).toContain('9.9.9')
  })
  it('版本号要整段匹配：0.2 不会取到 0.2.0 那一节', () => {
    expect(notes('0.2').status).not.toBe(0)
  })
  it('两份 README 的安装链接都是当前版本', () => {
    for (const f of ['README.md', 'README.en.md']) expect([f, readFileSync(join(root, f), 'utf8').includes(asset)]).toEqual([f, true])
  })
})

describe('变更记录标明动的是哪一档', () => {
  /**
   * 从 0.6.16 起，标题里带「行为」或「破坏性」的小节，每个顶层条目要以【稳定】或【试行】开头、后面有内容。
   * 回缺标记的「版本：条目开头」。小节里只许有条目和它们的缩进续行：不带符号的段落、别的列表写法也算缺标记；
   * 认不出版本号的标题按要查算，不当成旧版本。
   */
  const unmarked = (changelog: string) => {
    const out: string[] = []
    let version = ''
    let checked = false
    let inItem = false
    for (const line of changelog.split(/\r?\n/)) {
      if (/^##\s/.test(line)) { version = line.slice(2).trim().split(/[（(\s]/)[0]; checked = false }
      else if (/^###\s/.test(line)) { checked = /行为|破坏性|BREAKING/i.test(line) && due(version); inItem = false }
      else if (checked && line.trim() !== '') {
        if (/^\s/.test(line) && inItem) continue
        inItem = true
        if (!/^- 【(?:稳定|试行)】\s*\S/.test(line)) out.push(`${version}：${line.trim().replace(/^[-*+]\s+/, '').slice(0, 38)}`)
      }
    }
    return out
  }
  const due = (version: string) => {
    const m = /^\[?v?(\d+)\.(\d+)\.(\d+)/.exec(version)
    if (!m) return true
    const [major, minor, patch] = m.slice(1).map(Number)
    return major > 0 || minor > 6 || (minor === 6 && patch >= 16)
  }

  // @spec SMV-HYGIENE-018
  it('0.6.16 起（含未发布）每条行为变化都标着【稳定】或【试行】', () => {
    expect(unmarked(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'))).toEqual([])
  })
  // @spec SMV-HYGIENE-018
  it.each<[string, string, string[]]>([
    ['未发布一节', '## 未发布\n### 行为变了\n- 【稳定】甲\n- 乙\n  - 乙的细目\n', ['未发布：乙']],
    ['0.6.16', '## 0.6.16（2026-12-30）\n### 行为变化\n- 甲\n', ['0.6.16：甲']],
    ['标题带补充、次版本号更大', '## 0.7.0（2027-01-01）\n### 行为变化（文字）\n- 【别的】甲\n', ['0.7.0：【别的】甲']],
    ['破坏性一节', '## 0.7.0\n### 破坏性（BREAKING）\n- 甲\n', ['0.7.0：甲']],
    ['标题里带「行为」的别的写法', '## 0.6.17\n### 修正（行为变化）\n- 甲\n### 外部请求行为\n- 乙\n', ['0.6.17：甲', '0.6.17：乙']],
    ['版本号带方括号或预发布后缀', '## [0.6.16]\n### 行为变化\n- 甲\n##  0.6.16-rc.1\n### 行为变化\n- 乙\n', ['[0.6.16]：甲', '0.6.16-rc.1：乙']],
    ['缩进的、编号的、不带符号的', '## 0.6.16\n### 行为变化\n  - 甲\n### 行为变化\n1. 乙\n### 行为变化\n丙\n', ['0.6.16：甲', '0.6.16：1. 乙', '0.6.16：丙']],
    ['只有标记没有内容', '## 0.6.16\n### 行为变化\n- 【稳定】\n', ['0.6.16：【稳定】']],
    ['标记不在开头', '## 0.10.2\n### 行为变了\n* 甲【稳定】\n', ['0.10.2：甲【稳定】']],
  ])('%s里缺标记：点出是哪一版哪一条', (_name, text, expected) => {
    expect(unmarked(text)).toEqual(expected)
  })
  // @spec SMV-HYGIENE-018
  it('更早的版本与别的小节不查', () => {
    expect(unmarked('## 未发布\n### 加了什么\n- 甲\n## 0.6.15（2026-12-23）\n### 行为变化\n- 乙\n## 0.5.20\n### 行为变化\n- 丙\n')).toEqual([])
  })
})
