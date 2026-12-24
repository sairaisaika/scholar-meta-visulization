/**
 * 模板句的一片——标签账本界面上的句子：模型建议的置信度、标签结论由谁定、修改申请的改动。
 * 中文在上、英文紧跟在下；句子在整本词典里的先后次序由 ../builtin.ts 按片拼回，片内的次序就是这里写的次序。
 */
import type { LocalizedText } from '../catalog'

type LedgerTextKey = 'suggestion_confidence' | 'work_tag_decided' | 'work_tag_reviewed' | 'request_changes'
export const ledgerText: LocalizedText<LedgerTextKey> = {
  zh: {
    suggestion_confidence: '置信度 {value}',
    work_tag_decided: '{state}（由{tier}决定）',
    work_tag_reviewed: '{state}（经{tier}审核）',
    request_changes: '加：{add}；去：{remove}',
  },
  en: {
    suggestion_confidence: 'Confidence {value}',
    work_tag_decided: '{state} (decided by {tier})',
    work_tag_reviewed: '{state} (reviewed by {tier})',
    request_changes: 'Add: {add}; remove: {remove}',
  },
}
