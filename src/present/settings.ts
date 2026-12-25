/**
 * 插件设置页（后台）：按注册表逐项生成表单字段。
 */
import type { EvidenceSettingGroup, EvidenceSettingIssue, EvidenceSettingKey, EvidenceSettings } from '../types'
import { EVIDENCE_SETTINGS } from '../settings'
import type { PresentOptions } from './context'
import { context } from './context'

export interface SettingFieldView {
  key: EvidenceSettingKey
  label: string
  help: string
  type: 'enum' | 'integer' | 'boolean' | 'string'
  value: string | number | boolean
  default: string | number | boolean
  /** 与缺省值不同（后台可以显示「恢复缺省」） */
  changed: boolean
  options: Array<{ value: string; label: string }> | null
  min: number | null
  max: number | null
  max_length: number | null
  unit_text: string | null
  apply_text: string
  scope: 'server' | 'public'
  since: string
  /** 这个键上次保存时的问题（值不合法被退回缺省值等） */
  issue_text: string | null
}

export interface SettingsFormView {
  groups: Array<{ group: EvidenceSettingGroup; title: string; fields: SettingFieldView[] }>
  /** 当前版本认不出的键（多半来自更新版本的清单）：升级后自动生效 */
  unknown: Array<{ key: string; text: string }>
}

/** 设置页：按注册表逐项生成表单字段（新版本加的设置项升级后自动出现在这里）。 */
export function presentSettingsForm(values: EvidenceSettings, issues: readonly EvidenceSettingIssue[] = [], opts: PresentOptions = {}): SettingsFormView {
  const c = context(opts)
  const issueFor = new Map(issues.map((i) => [i.key, i.code]))
  const groups = new Map<EvidenceSettingGroup, SettingFieldView[]>()
  for (const d of EVIDENCE_SETTINGS) {
    const text = c.m.setting[d.key]
    const code = issueFor.get(d.key)
    const field: SettingFieldView = {
      key: d.key,
      label: text.label,
      help: text.help,
      type: d.type,
      value: values[d.key],
      default: d.default,
      changed: values[d.key] !== d.default,
      options: d.options ? d.options.map((o) => ({ value: o, label: text.options?.[o] ?? o })) : null,
      min: d.min ?? null,
      max: d.max ?? null,
      max_length: d.maxLength ?? null,
      unit_text: d.unit ? c.m.settingUnit[d.unit] : null,
      apply_text: c.m.settingApply[d.apply],
      scope: d.scope,
      since: d.since,
      issue_text: code ? c.m.settingIssue[code] : null,
    }
    const list = groups.get(d.group) ?? []
    list.push(field)
    groups.set(d.group, list)
  }
  return {
    groups: [...groups.entries()].map(([group, fields]) => ({ group, title: c.m.settingGroup[group], fields })),
    unknown: issues.filter((i) => i.code === 'unknown_key').map((i) => ({ key: i.key, text: c.m.settingIssue.unknown_key })),
  }
}
