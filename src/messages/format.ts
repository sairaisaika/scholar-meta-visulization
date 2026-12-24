/**
 * 词典的三个小工具：在一本词典上改几句、替换模板里的占位符、列出模板用到的占位符。
 * 不认识任何一句具体的文案，也不管内置词典怎么拼（见 builtin.ts）。
 */
import type { EvidenceMessageCatalog } from './catalog'

type Sections = Omit<EvidenceMessageCatalog, 'bucket'>
/** 在一份词典上改几句（逐节浅合并；bucket 逐维度合并）。 */
export function mergeMessages(
  base: EvidenceMessageCatalog,
  override: { [K in keyof Sections]?: Partial<Sections[K]> } & { bucket?: EvidenceMessageCatalog['bucket'] },
): EvidenceMessageCatalog {
  const out = { ...base } as Record<string, unknown>
  for (const [section, patch] of Object.entries(override)) {
    if (!patch) continue
    if (section === 'bucket') {
      const merged: Record<string, Record<string, string>> = { ...(base.bucket as Record<string, Record<string, string>>) }
      for (const [dim, labels] of Object.entries(patch as Record<string, Record<string, string>>)) merged[dim] = { ...(merged[dim] ?? {}), ...labels }
      out.bucket = merged
    } else {
      out[section] = { ...(base as unknown as Record<string, object>)[section], ...(patch as object) }
    }
  }
  return out as unknown as EvidenceMessageCatalog
}

/** `{name}` 占位符替换；变量缺失时原样保留占位符（宁可露出来，也不静默吞掉）。 */
export function formatMessage(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m))
}

/** 模板里出现的占位符名（测试用来比对中英两份是否一致）。 */
export function placeholders(template: string): string[] {
  return [...new Set([...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort()
}
