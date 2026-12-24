/**
 * 词典的一片——标签账本与打标签交换包：信任层级、结论状态、申请状态、账本拒绝的原因、交换包的问题。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

export const trustTier: LocalizedSection<'trustTier'> = {
  zh: { maintainer: '维护者', editor: '编辑', contributor: '贡献者', model: '模型' },
  en: { maintainer: 'maintainer', editor: 'editor', contributor: 'contributor', model: 'model' },
}

export const workTagState: LocalizedSection<'workTagState'> = {
  zh: { present: '有', absent: '没有', disputed: '有争议（不计入统计，等审核）' },
  en: { present: 'Present', absent: 'Absent', disputed: 'Disputed (left out of counts until reviewed)' },
}

export const requestStatus: LocalizedSection<'requestStatus'> = {
  zh: { open: '待审核', accepted: '已通过', rejected: '已驳回', withdrawn: '已撤回' },
  en: { open: 'Open', accepted: 'Accepted', rejected: 'Rejected', withdrawn: 'Withdrawn' },
}

export const ledgerRefusal: LocalizedSection<'ledgerRefusal'> = {
  zh: {
    invalid_tag: '标签不合法。',
    invalid_work: '认不出这篇论文的 id（要 openalex:W…、doi:10.…/… 或 来源:编号）。',
    needs_change_request: '这会推翻更高一级的结论，请提交修改申请。',
    not_open: '这个申请已经处理过了。',
    self_review: '不能审核自己的申请。',
    insufficient_tier: '你的层级不够审核这个申请。',
    not_a_person: '只有人能提交或审核申请。',
    empty_request: '申请至少要有一处改动和一段理由。',
    not_requester: '只有申请人能撤回。',
    not_found: '找不到这个申请。',
  },
  en: {
    invalid_tag: 'The tag is invalid.',
    invalid_work: 'Unrecognised paper id (use openalex:W…, doi:10.…/… or source:id).',
    needs_change_request: 'This would overturn a decision made at a higher tier; please file a change request.',
    not_open: 'This request has already been decided.',
    self_review: 'You cannot review your own request.',
    insufficient_tier: 'Your tier is not high enough to review this request.',
    not_a_person: 'Only people can file or review requests.',
    empty_request: 'A request needs at least one change and a reason.',
    not_requester: 'Only the requester can withdraw it.',
    not_found: 'Request not found.',
  },
}

export const contributionIssue: LocalizedSection<'contributionIssue'> = {
  zh: {
    not_an_object: '交换包的格式不对，整包没有收。',
    bad_tagger: '交换包没有写明是哪个模型、哪个版本，整包没有收。',
    too_many_items: '一次交的论文太多，超出的部分没有收。',
    bad_work_id: '认不出这篇论文的 id，这一条没有收。',
    duplicate_work: '同一篇论文在包里出现了两次，后一条没有收。',
    no_valid_tags: '这一条没有可收的标签（都不合法、在词表外或置信度太低）。',
  },
  en: {
    not_an_object: 'The package is malformed; nothing was accepted.',
    bad_tagger: 'The package does not name its model and version; nothing was accepted.',
    too_many_items: 'Too many papers in one package; the rest were not accepted.',
    bad_work_id: 'Unrecognised paper id; this item was not accepted.',
    duplicate_work: 'The same paper appears twice; the later item was not accepted.',
    no_valid_tags: 'No acceptable tags in this item (invalid, outside the vocabulary, or below the confidence threshold).',
  },
}
