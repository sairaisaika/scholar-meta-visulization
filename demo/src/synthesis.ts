import { buildSynthesisTable, intakeOutcomeRows, type SynthesisContext } from '../../src/synthesis'

const app = document.querySelector<HTMLElement>('#app')!
app.innerHTML = `<h1>研究量了好几样东西时，怎么摆</h1><p><strong>数据全是编的，不是研究结论，也不是健康建议。</strong></p><p>量的每样东西单独一块：量的是什么、用什么单位、多久以后、和什么比、出处在哪。不同的东西不加成一个总分——就像身高和体重不能加在一起。</p><p><a href="index.html">回到主演示</a></p><label>这 5 个研究的人是不是同一批 <select id="scenario"><option value="independent">不是：5 批不同的人</option><option value="shared">是：同一批人（不能当成 5 份证据合起来）</option></select></label><div id="result"></div>`
const esc = (x: unknown) => String(x ?? '没写').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const fmt = (x: number | null | undefined) => typeof x === 'number' ? x.toFixed(2) : '没写'
const reasons: Record<string, string> = { dependence_unverified: '还没核对是不是同一批人', dependent_observations: '用的是同一批人，或同一个研究的重复结果', not_poolable_kind: '这种信息只能看，不能算', unsupported_design: '这种研究做法不能在这里合起来', missing_effect: '没写效果有多大', not_applicable: '没有能合起来的数', too_few_studies: '不同的研究太少', unreviewed: '还没人审过', no_variance: '没写范围', mixed_metrics: '用的尺子不一样', orientation_unclear: '「越大越好」还是「越小越好」没统一', mixed_designs: '研究做法不一样' }

function render() {
  const shared = (document.querySelector<HTMLSelectElement>('#scenario')!).value === 'shared'
  const inputs = Array.from({ length: 5 }, (_, i) => intakeOutcomeRows({ id: `synthetic-${i + 1}`, title: `合成报告 ${i + 1}`, study_design: 'rct', tags: ['example'] }, ['function', 'burden'].map((outcome, j) => ({
    id: outcome,
    effect: { metric: 'md', value: (j ? -1 : 2) + i * 0.1, ci_low: (j ? -2 : 1) + i * 0.1, ci_high: (j ? 0 : 3) + i * 0.1, n: 80, higher_is_better: !j },
    context: { study_id: `study-${i}`, dependence_id: shared ? 'same-participants' : `participants-${i}`, outcome: j ? '负担' : '功能', population: '合成成人样本', comparison: 'A 对 B', timepoint: '12 周', unit: j ? '负担量表分' : '功能量表分', analysis: 'unadjusted', kind: 'continuous', locator: `合成表 2 / 行 ${j + 1}`, reviewed: true, independence_verified: true },
  })), { source_label: 'Synthetic fixture', retrieved_at: '2026-10-21T00:00:00Z' }))
  const records = inputs.flatMap(r => r.records)
  const contexts = inputs.flatMap(r => r.contexts)
  const composite = intakeOutcomeRows({ id: 'composite', title: '合成复合指标说明', study_design: 'other' }, [{ id: 'index', context: {
    study_id: 'study-index', dependence_id: 'index-population', outcome: '效益与成本复合指标', population: '合成样本', comparison: '描述', timepoint: '12 周', unit: '自定义指数', analysis: 'declared', kind: 'composite', locator: '合成附录 A', reviewed: true, independence_verified: false,
    components: [{ label: '效益', value: 2, unit: '量表分', weight: 0.5 }, { label: '成本', value: 10, unit: 'USD', weight: 0.5 }], formula: '原文声明；不同单位，未执行加权',
  } }])
  records.push(...composite.records)
  contexts.push(...composite.contexts)
  const table = buildSynthesisTable(records, contexts)
  const c = table.counts
  document.querySelector<HTMLElement>('#result')!.innerHTML = `<p class="counts">${c.reports} 份报告 · ${c.studies} 个研究 · ${c.observations} 个结果 · 分成 ${table.facets.length} 块 · 不算总分</p>` + table.facets.map(f => {
    const rows = table.rows.filter(r => f.record_ids.includes(r.record.id))
    const context = rows[0].context as SynthesisContext
    const p = f.pooling?.estimate
    return `<section><h2>${esc(context.outcome)}</h2><p>${esc(context.population)} / ${esc(context.comparison)} / ${esc(context.timepoint)} / ${esc(context.unit)}</p><p>${p ? `这一块合起来：${fmt(p.estimate)}，大概在 ${fmt(p.ci_low)} 到 ${fmt(p.ci_high)} 之间（${p.k} 个研究）` : `不合起来：${f.blockers.map(b => esc(reasons[b] ?? '要人来核对')).join('、')}`}</p><div class="scroll"><table><thead><tr><th>报告 / 研究</th><th>数字 [范围]</th><th>图（同一块里单位相同）</th><th>出处 / 由什么组成</th></tr></thead><tbody>${rows.map(r => {
      const e = r.record.effect
      const glyph = e?.value !== null && e?.value !== undefined && e.ci_low !== null && e.ci_high !== null ? `<svg viewBox="0 0 240 32" role="img" aria-label="${esc(`${fmt(e.value)} [${fmt(e.ci_low)}, ${fmt(e.ci_high)}]`)}"><line x1="120" x2="120" y1="0" y2="32" stroke="#aab"/><line x1="${120 + e.ci_low * 25}" x2="${120 + e.ci_high * 25}" y1="16" y2="16" stroke="#16766b" stroke-width="2"/><circle cx="${120 + e.value * 25}" cy="16" r="4" fill="#16766b"/></svg>` : '没有数字（不画假的）'
      return `<tr><td>${esc(r.context?.report_id)}<br>${esc(r.context?.study_id)}</td><td>${e ? `${fmt(e.value)} [${fmt(e.ci_low)}, ${fmt(e.ci_high)}]` : '没写效果有多大'}</td><td>${glyph}</td><td>${esc(r.context?.locator)}${r.context?.components ? `<br>${r.context.components.map(x => `${esc(x.label)} ${esc(x.value)} ${esc(x.unit)} / 占 ${esc(x.weight)}`).join('<br>')}<br>${esc(r.context.formula)}` : ''}</td></tr>`
    }).join('')}</tbody></table></div><small>点是结果，线是大概的范围。竖线 0 表示「两边一样」。不同的块不能共用一个「总效果」。表里的行数不等于研究数。</small></section>`
  }).join('')
}
document.querySelector('#scenario')!.addEventListener('change', render)
render()
