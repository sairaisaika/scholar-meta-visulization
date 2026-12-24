/**
 * 词典的一片——偏倚风险与证据确定性（GRADE）：工具名、判断、风险档，确定性的四档、含义、升降级理由。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

export const rob: LocalizedSection<'rob'> = {
  zh: {
    tool: { rob2: 'RoB 2', robins_i: 'ROBINS-I', other: '其他工具' },
    judgement: {
      low: '低风险', some_concerns: '有一些担忧', high: '高风险', moderate: '中等风险', serious: '严重风险', critical: '极严重风险',
      no_information: '信息不足', unclear: '不清楚',
    },
    band: { low: '低风险', concerns: '有担忧', high: '高风险', critical: '极严重', unknown: '信息不足' },
  },
  en: {
    tool: { rob2: 'RoB 2', robins_i: 'ROBINS-I', other: 'Other tool' },
    judgement: {
      low: 'Low risk', some_concerns: 'Some concerns', high: 'High risk', moderate: 'Moderate risk', serious: 'Serious risk',
      critical: 'Critical risk', no_information: 'No information', unclear: 'Unclear',
    },
    band: { low: 'Low', concerns: 'Some concerns', high: 'High', critical: 'Critical', unknown: 'No information' },
  },
}

export const certainty: LocalizedSection<'certainty'> = {
  zh: {
    level: { high: '高', moderate: '中', low: '低', very_low: '极低' },
    // 各档含义按 Balshem et al. 2011（J Clin Epidemiol 64(4):401–406）表 2 意译
    meaning: {
      high: '很有把握：真实的效果和算出来的差不多。',
      moderate: '比较有把握：真实的效果很可能和算出来的差不多，但也可能差得不少。',
      low: '把握不大：真实的效果可能和算出来的差得不少。',
      very_low: '几乎没有把握：真实的效果很可能和算出来的差得不少。',
    },
    down: { risk_of_bias: '研究做法上可能有毛病', inconsistency: '各研究结果对不上', indirectness: '研究的人或做法和问题不太对得上', imprecision: '数字范围太宽', publication_bias: '结果不好看的研究可能没发表' },
    up: { large_effect: '效果很大', dose_response: '用得越多效果越大', plausible_confounding: '别的因素只会让效果看起来更小' },
  },
  en: {
    level: { high: 'High', moderate: 'Moderate', low: 'Low', very_low: 'Very low' },
    // Plain-language paraphrase of Balshem et al. 2011 (J Clin Epidemiol 64(4):401–406), table 2
    meaning: {
      high: 'Very sure: the real effect is close to the number we got.',
      moderate: 'Fairly sure: the real effect is probably close to the number we got, but it could be quite different.',
      low: 'Not very sure: the real effect may be quite different from the number we got.',
      very_low: 'Hardly sure at all: the real effect is probably quite different from the number we got.',
    },
    down: {
      risk_of_bias: 'possible flaws in how the studies were done',
      inconsistency: 'studies disagreeing',
      indirectness: 'studies not quite matching the question',
      imprecision: 'ranges that are too wide',
      publication_bias: 'studies with unwelcome results possibly left unpublished',
    },
    up: {
      large_effect: 'a large effect',
      dose_response: 'more of it giving a bigger effect',
      plausible_confounding: 'other factors that would only make the effect look smaller',
    },
  },
}
