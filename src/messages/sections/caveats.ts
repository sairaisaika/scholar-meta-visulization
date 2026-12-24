/**
 * 词典的一片——图注限定：每条限定给读者的一句话。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

export const caveat: LocalizedSection<'caveat'> = {
  zh: {
    recent_years_lag: '最近 1–2 年的数字必然偏低：新论文要过一段时间才会被索引（图上用虚线或空心表示）。',
    producer_not_population: '这是「哪里的机构在发表」，不是「哪里的人被研究了」。',
    multi_label: '一篇可以同时算进好几类，各类加起来会超过总数；所以不能画成饼图或堆满 100% 的图。',
    unknown_excluded: '分不出类的作品不算进总数，也不算进任何一类。',
    oa_nominal: '标称开放获取不等于点开就能读到全文。',
    not_study_design: '这是出版物形态（论文、综述、预印本…），不是研究设计：随机对照试验和横断面调查在这里都叫「论文」。',
    retraction_lower_bound: '撤稿数是数据源标注到的下限，实际可能更多。',
    cooccurrence_not_citation: '两个标签相连只表示它们被打在同一篇文章上：不是引用、不是合作，也不代表意思相近。',
    focus_diagonal: '你选中的那个标签自己那一格总是等于总数：这是筛选出来的，不是什么发现。',
    onsite_self_selected: '站内文章是作者自己选题写的，不是按检索式系统收集的样本，不代表这个领域的文献全貌。',
    self_reported: '研究类型、结果、效果的数字都是作者自己填的，没有别人核对过。',
    small_corpus: '记录不到 30 条：百分比和「谁跟谁有关」都很不稳，只能当线索看。',
    sample_not_population: '列表只是示例（被引最多的几篇），不代表全体；被引多说明受关注，不说明结论可靠。',
    machine_binding: '这个标签对应的主题是按名字自动匹配的，还没有经过人工确认，可能配错。',
    positive_rate_not_efficacy: '阳性率只说明「多少文章说结果显著」，不说明「这个办法有没有用」；光数显著不显著是公认不可靠的做法（Cochrane Handbook 12.2.2.1）。',
    model_decided_tags: '有些标签是模型打的、还没有人确认过；人工审核之后数字可能会变。',
    disputed_tags_excluded: '审核意见不一致的标签暂不计入，定下来之后再算。',
    primary_location_only: '期刊按主要发表位置算：同一篇的预印本、机构库版本不另算；能免费读的版本可能在别处。',
    community_annotated: '这些内容来自公开的社区标注（很多人投票，看支持的比例够不够稳才定），本站编辑没有核对过。',
    single_extraction: '这个数字只有一个人抄过，还没有第二个人自己再抄一遍核对。',
    community_pending_excluded: '有些社区标注的支持还不够，暂不计入。',
  },
  en: {
    recent_years_lag: 'The last 1–2 years are always undercounted because new papers take time to be indexed (drawn dashed or hollow).',
    producer_not_population: 'This shows where the publishing institutions are, not where the studied people are.',
    multi_label: 'A work can count in several groups, so the groups add up to more than the total; never draw this as a pie or a 100% stack.',
    unknown_excluded: 'Works that cannot be sorted are left out of the total and out of every group.',
    oa_nominal: 'Nominal open access does not guarantee you can read the full text.',
    not_study_design: 'This is the publication type (article, review, preprint…), not the study design: trials and surveys are both "articles" here.',
    retraction_lower_bound: 'Retractions are a lower bound: only those the source has flagged.',
    cooccurrence_not_citation: 'A link means two tags were put on the same article. It is not a citation, a collaboration, or a sign that the tags mean similar things.',
    focus_diagonal: 'The tag you picked always matches the total in its own cell; that comes from filtering, not a finding.',
    onsite_self_selected: 'On-site articles were chosen by their authors, not collected by a systematic search, so they do not represent the whole literature.',
    self_reported: 'Study type, results and effect numbers were filled in by the authors themselves; nobody else has checked them.',
    small_corpus: 'Fewer than 30 records: percentages and "what goes with what" are shaky; treat them as leads only.',
    sample_not_population: 'The list is a sample (the most-cited works), not the whole; being cited a lot means attention, not reliability.',
    machine_binding: 'This tag was matched to the topic automatically by name and has not been reviewed; the match may be wrong.',
    positive_rate_not_efficacy: 'The positive-result rate only says how many articles call their result significant, not whether the treatment works; just counting significant vs not is a known unreliable method (Cochrane Handbook 12.2.2.1).',
    model_decided_tags: 'Some tags were assigned by a model and not yet confirmed by a person; counts may change after review.',
    disputed_tags_excluded: 'Tags that reviewers disagree on are left out until the disagreement is settled.',
    primary_location_only: 'Journals are counted by primary location: preprints and repository copies of the same work are not counted separately, and the free version may be hosted elsewhere.',
    community_annotated: 'These come from public community tagging (many people vote; decided once the share who agree is clearly high enough); this site\'s editors have not checked them.',
    single_extraction: 'Only one person has copied this number so far; nobody has copied it again on their own to check.',
    community_pending_excluded: 'Some community annotations do not yet have enough support and are left out.',
  },
}
