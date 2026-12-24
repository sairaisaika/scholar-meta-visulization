/**
 * 模板句的一片——两处以上界面共用的句子：列举、并列、分句之间的分隔符。
 * 中文在上、英文紧跟在下；句子在整本词典里的先后次序由 ../builtin.ts 按片拼回，片内的次序就是这里写的次序。
 */
import type { LocalizedText } from '../catalog'

type SeparatorTextKey = 'list_sep' | 'parts_sep' | 'clause_sep'
export const separatorText: LocalizedText<SeparatorTextKey> = {
  zh: {
    list_sep: '、',
    parts_sep: ' · ',
    clause_sep: '；',
  },
  en: {
    list_sep: ', ',
    parts_sep: ' · ',
    clause_sep: '; ',
  },
}
