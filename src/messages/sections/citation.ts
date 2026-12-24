/**
 * 词典的一片——引用的用途：短名、整句里的说法、给读者的白话，以及是谁标的。
 * 每一节中文在上、英文紧跟在下；整本词典里各节的先后次序不在这里定（见 ../builtin.ts）。
 */
import type { LocalizedSection } from '../catalog'

export const citation: LocalizedSection<'citation'> = {
  zh: {
    label: {
      background: '背景', uses_method: '用了方法', uses_data: '用了数据', extends: '往前推进',
      replicates: '重复验证', confirms: '结果一致', disputes: '结果不一致', reviews: '综述',
    },
    phrase: {
      background: '把它当作背景', uses_method: '用了它的方法或工具', uses_data: '用了它的数据', extends: '在它的基础上往前推进',
      replicates: '重复了它的研究', confirms: '结果与它一致', disputes: '结果与它不一致或对它提出质疑', reviews: '把它纳入综述',
    },
    meaning: {
      background: '交代背景：说明这个问题以前有人研究过。这是最常见的引用，本身不推进结论，也不说明两篇的结论一致不一致。',
      uses_method: '推进的是方法：它提出或检验过的方法、量表或工具，被后来的研究拿去实际使用了。',
      uses_data: '推进的是数据的再利用：同一批数据被拿去回答新的问题。',
      extends: '推进的是结论本身：在它的发现上再往前走一步——换一群人、加一个条件，或者回答它留下的问题。',
      replicates: '推进的是可靠性：用相同或相近的方法再做一遍，看结果能不能再现（再现了没有，看是否同时标了「结果一致 / 不一致」）。',
      confirms: '推进的是可信度：又一项研究得到了一致的结果，结论多了一份独立的支持（各自做得好不好仍要另看）。',
      disputes: '推进的是讨论：得到了不一致的结果或提出了质疑。这是科学的正常部分，不等于它错了，但说明这个问题还没有定论。',
      reviews: '推进的是整理：把它和同类研究放在一起汇总评价，读综述能看到它在整片研究里的位置。',
    },
    declarer: { author: '作者标注', editor: '编辑标注', machine: '机器判读，未经人工核对' },
  },
  en: {
    label: {
      background: 'Background', uses_method: 'Uses method', uses_data: 'Uses data', extends: 'Builds on',
      replicates: 'Replicates', confirms: 'Agrees', disputes: 'Disagrees', reviews: 'Reviews',
    },
    phrase: {
      background: 'cites it as background', uses_method: 'uses its method or tool', uses_data: 'uses its data', extends: 'builds on it',
      replicates: 'repeats its study', confirms: 'finds results consistent with it', disputes: 'finds different results or questions it',
      reviews: 'includes it in a review',
    },
    meaning: {
      background: 'Sets the scene: shows the question has been studied before. The most common kind of citation; it does not move the findings forward and says nothing about whether the two agree.',
      uses_method: 'Advances the methods: a method, scale or tool it introduced or tested is being put to work in later research.',
      uses_data: 'Advances data reuse: the same data are used to answer a new question.',
      extends: 'Advances the findings themselves: takes them a step further, to a new group of people, an extra condition, or a question it left open.',
      replicates: 'Advances reliability: repeats it with the same or a similar method to see whether the result holds (whether it did is marked as agrees or disagrees).',
      confirms: 'Advances confidence: another study found consistent results, one more independent line of support (how well each was done still matters).',
      disputes: 'Advances the debate: found different results or questioned its conclusions. A normal part of science; it does not mean it was wrong, but the question is not settled.',
      reviews: 'Advances the overview: weighs it together with similar studies, so a review shows where it sits among the rest.',
    },
    declarer: { author: 'marked by the author', editor: 'marked by an editor', machine: 'machine-classified, not checked by a person' },
  },
}
