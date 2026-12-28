/**
 * 特征测试（只钉现状，不带场景标记）：外来链接的验形 `src/url.ts` 的直接测试（以前只经过站内入口的转出间接测到）。
 */
import { safeHttpUrl } from '../src/url'

describe('特征：safeHttpUrl', () => {
  it('收：http / https 的绝对地址，协议大小写不计，端口最多 5 位，路径、查询、片段随意；去首尾空白，其余原样返回', () => {
    for (const u of [
      'https://example.org', 'http://example.org/', 'HTTPS://EXAMPLE.ORG/A', 'https://example.org:8443/a/b?c=1#d', 'https://example.org?x=1', 'https://example.org#top',
      'https://sub.example.org/路径/中文', 'https://example.org:1', 'https://example.org:65535', 'https://localhost/x', 'https://127.0.0.1:8080/x',
    ]) expect(safeHttpUrl(u)).toBe(u)
    expect(safeHttpUrl('  https://example.org/a  ')).toBe('https://example.org/a')
    expect(safeHttpUrl('https://example.org/a\n')).toBe('https://example.org/a')
  })

  it('不收：别的协议、相对地址、主机里带 @ / 空白 / 反斜杠、端口不是 1 到 5 位数字、中间有空白或控制字符、不是字符串、太长', () => {
    for (const u of [
      'javascript:alert(1)', 'data:text/html,hi', 'ftp://example.org', 'mailto:a@example.org', '//example.org/x', '/x', 'example.org', 'https:/example.org', 'https://', 'https:///x',
      'https://real.example@evil.example/', 'https://user:pass@example.org/', 'https://exa mple.org', 'https://example.org\\@evil.example', 'https://example.org:/x', 'https://example.org:123456',
      'https://example.org:80a', 'https://example.org/a b', 'https://example.org/\u0000', 'https://example.org/a\tb', 'https://example.org/\u007f', 'https://[::1]/x', '',
    ]) expect([u, safeHttpUrl(u)]).toEqual([u, null])
    for (const x of [null, undefined, 7, {}, ['https://example.org'], new String('https://example.org')]) expect(safeHttpUrl(x)).toBeNull()
  })

  it('长度上限 2048（按去空白之前的原文算）', () => {
    const base = 'https://example.org/'
    expect(safeHttpUrl(base + 'a'.repeat(2048 - base.length))).toHaveLength(2048)
    expect(safeHttpUrl(base + 'a'.repeat(2049 - base.length))).toBeNull()
    expect(safeHttpUrl(`${base}a${' '.repeat(2048)}`)).toBeNull()
  })

  // @spec SMV-INTAKE-007
  it('端口大于 65535 的不收：拿去 new URL() 会抛', () => {
    for (const port of ['65536', '99999']) {
      for (const rest of ['', '/', '?x=1', '#a']) expect([port, rest, safeHttpUrl(`https://example.org:${port}${rest}`)]).toEqual([port, rest, null])
    }
    for (const u of ['https://example.org:65535/', 'https://example.org/a:99999', 'https://example.org/?p=:99999', 'https://example.org:00080/']) expect(safeHttpUrl(u)).toBe(u)
  })

  it('不拆主机名：查询串里的 @ 照收', () => {
    expect(safeHttpUrl('https://example.org/?to=a@b.example')).toBe('https://example.org/?to=a@b.example')
    expect(safeHttpUrl('https://example.org/path@x')).toBe('https://example.org/path@x')
  })
})
