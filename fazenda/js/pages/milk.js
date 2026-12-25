// PRODUÇÃO DE LEITE — registro, histórico, produção por animal e painel da fazenda.
import * as db from '../db.js';
import * as S from '../services.js';
import * as F from '../forms.js';
import * as St from '../stats.js';
import { can } from '../auth.js';
import { icon, $, $$, badge, mountTable, chart, COLORS, pageHead, statCard } from '../ui.js';
import { esc, fmtDate, fmtNum, today, addDays, inRange, sum, groupBy, num, periodRange, previousRange, periodLabel, PERIODS, fmtMonthShort, diffDays, monthKey, toISODate } from '../util.js';
import { shiftLabel } from '../config.js';
import { animalLink } from './herd.js';
import { listPage, pageState, periodSelect, bindPeriod, rangeOf, sumBox } from './common.js';

export function register(el) {
  const t = today();
  const day = St.milkDays({ from: t, to: t })[0] || { manha: 0, tarde: 0, noite: 0, total: 0 };
  const yest = St.milkTotal({ from: addDays(t, -1), to: addDays(t, -1) });
  const cows = St.lactatingCount();
  const lastCol = db.where('milk_production', m => St.isCollection(m)).sort((a, b) => b.date.localeCompare(a.date))[0];
  const chk = lastCol ? St.collectionCheck({ from: lastCol.date, to: lastCol.date })[0] : null;
  el.innerHTML = `${pageHead('Registrar produção', 'O leite é lançado pelo total de cada ordenha: manhã, tarde e noite. O total do dia é a soma dos três.')}
    <div class="qgrid" style="margin-bottom:18px">
      ${can('milk.edit') ? `<button class="qtile" data-go="day"><span class="qi">${icon('milk', 26)}</span><b>Medição da fazenda</b><span>Total de manhã, tarde e noite</span></button>
      <button class="qtile" data-go="col"><span class="qi">${icon('truck', 26)}</span><b>Medição da coleta</b><span>Litros que a coleta informou</span></button>` : ''}
    </div>
    <div class="stats">
      ${statCard({ label: 'Hoje — manhã', value: `${fmtNum(day.manha)} L`, icon: 'milk', tone: 'blue' })}
      ${statCard({ label: 'Hoje — tarde', value: `${fmtNum(day.tarde)} L`, icon: 'milk', tone: 'blue' })}
      ${statCard({ label: 'Hoje — noite', value: `${fmtNum(day.noite)} L`, icon: 'milk', tone: 'blue' })}
      ${statCard({ label: 'Total do dia', value: `${fmtNum(day.total)} L`, sub: `ontem ${fmtNum(yest)} L${cows ? ` · ${fmtNum(day.total / cows)} L por vaca (${fmtNum(cows, 0)} em lactação)` : ''}`, icon: 'droplet', tone: 'green' })}
      ${chk ? statCard({ label: `Última coleta — ${fmtDate(chk.date)}`, value: `${fmtNum(chk.collected)} L`, sub: `fazenda ${fmtNum(chk.farm)} L · ${diffText(chk.diff)}`, icon: 'truck', tone: Math.abs(chk.diff) < 0.005 ? 'green' : 'gold', href: '#/leite/coleta' }) : ''}
    </div>
    <div class="card"><div class="card-head"><h3>Últimos 7 dias</h3><span class="muted small">toque num dia para lançar ou corrigir</span></div><div id="week-t"></div></div>`;
  $('[data-go=day]', el) && ($('[data-go=day]', el).onclick = () => F.milkDayForm());
  $('[data-go=col]', el) && ($('[data-go=col]', el).onclick = () => F.collectionForm());
  const have = new Map(St.milkDays({ from: addDays(t, -6), to: t }).map(d => [d.date, d]));
  const cols = new Map(St.collectionCheck({ from: addDays(t, -6), to: t }).filter(c => c.collected != null).map(c => [c.date, c]));
  const rows = [...Array(7)].map((_, i) => { const d = addDays(t, -i); return { date: d, ...(have.get(d) || { manha: 0, tarde: 0, noite: 0, total: 0 }), col: cols.get(d) }; });
  const cell = (v) => v ? fmtNum(v) : '—';
  mountTable($('#week-t', el), {
    id: 'milk-week', rows, defaultSort: { key: 'date', dir: 'desc' },
    columns: [{ key: 'date', label: 'Data', render: (r) => fmtDate(r.date) },
      { key: 'manha', label: 'Manhã', align: 'right', render: (r) => cell(r.manha) }, { key: 'tarde', label: 'Tarde', align: 'right', render: (r) => cell(r.tarde) },
      { key: 'noite', label: 'Noite', align: 'right', render: (r) => cell(r.noite) },
      { key: 'total', label: 'Total', align: 'right', render: (r) => r.total ? `<b>${fmtNum(r.total)} L</b>` : '<span class="muted">—</span>' },
      { key: 'col', label: 'Coleta', align: 'right', value: (r) => r.col?.collected, render: (r) => r.col ? `${fmtNum(r.col.collected)} L <span class="small ${diffCls(r.col.diff)}">${diffText(r.col.diff)}</span>` : '<span class="muted">—</span>', hideSm: true }],
    onRowClick: can('milk.edit') ? (r) => F.milkDayForm({ date: r.date }) : null,
  });
}

const diffCls = (d) => d == null || Math.abs(d) < 0.005 ? '' : d < 0 ? 'delta-down' : 'delta-up';
const diffText = (d) => d == null ? '' : Math.abs(d) < 0.005 ? 'bateu' : `${d > 0 ? '+' : ''}${fmtNum(d)} L`;

// Coleta × fazenda: cada coleta comparada com o que a fazenda mediu desde a coleta anterior
export function collection(el) {
  listPage(el, {
    id: 'milk-coleta', title: 'Coleta × fazenda', sub: 'Cada coleta é comparada com o leite que a fazenda mediu desde a coleta anterior até o dia da coleta.',
    actions: can('milk.edit') ? `<button class="btn btn-primary" data-act="new">${icon('plus', 18)} Registrar coleta</button>` : '',
    bindActions: (root) => { const b = $('[data-act=new]', root); if (b) b.onclick = () => F.collectionForm(); },
    defaultPeriod: '30d', empty: 'Nenhuma coleta registrada no período.',
    filters: [{ type: 'period' }],
    rows: (st) => St.collectionCheck(rangeOf(st)).filter(c => c.collected != null),
    defaultSort: { key: 'date', dir: 'desc' },
    columns: [
      { key: 'date', label: 'Coleta', text: (c) => fmtDate(c.date), render: (c) => fmtDate(c.date) },
      { key: 'from', label: 'Leite da fazenda de', text: (c) => c.from === c.date ? fmtDate(c.date) : `${fmtDate(c.from)} a ${fmtDate(c.date)}`, render: (c) => c.from === c.date ? 'mesmo dia' : `${fmtDate(c.from)} a ${fmtDate(c.date)}`, hideSm: true },
      { key: 'farm', label: 'Fazenda', align: 'right', value: (c) => c.farm, render: (c) => `${fmtNum(c.farm)} L` },
      { key: 'collected', label: 'Coleta', align: 'right', value: (c) => c.collected, render: (c) => `<b>${fmtNum(c.collected)} L</b>` },
      { key: 'diff', label: 'Diferença', align: 'right', value: (c) => c.diff, render: (c) => `<span class="${diffCls(c.diff)}">${diffText(c.diff)}${c.pct != null && Math.abs(c.diff) >= 0.005 ? ` (${c.pct > 0 ? '+' : ''}${fmtNum(c.pct, 1)}%)` : ''}</span>` },
      { key: 'responsible', label: 'Informado por', value: (c) => c.row.responsible, hideSm: true },
    ],
    summary: (rows) => { const f = sum(rows, r => r.farm), c = sum(rows, r => r.collected); return sumBox([['Coletas', fmtNum(rows.length, 0)], ['Fazenda mediu', `${fmtNum(f)} L`], ['Coleta informou', `${fmtNum(c)} L`], ['Diferença', `<span class="${diffCls(c - f)}">${diffText(c - f)}${f && Math.abs(c - f) >= 0.005 ? ` (${fmtNum((c - f) / f * 100, 1)}%)` : ''}</span>`]]); },
    onRowClick: can('milk.edit') ? (c) => F.collectionForm(c.row.id) : null,
  });
}

const kindOf = (m) => St.isCollection(m) ? 'coleta' : m.animal_id ? 'vaca' : 'fazenda';
export function history(el) {
  listPage(el, {
    id: 'milk-hist', title: 'Histórico de produção', sub: 'Todos os lançamentos: medição da fazenda, coletas e lançamentos antigos por vaca. Toque em uma linha para corrigir (a alteração fica registrada na auditoria).',
    actions: can('milk.edit') ? `<button class="btn btn-primary" data-act="new">${icon('plus', 18)} Registrar</button>` : '',
    bindActions: (root) => { const b = $('[data-act=new]', root); if (b) b.onclick = () => F.milkDayForm(); },
    defaultPeriod: '7d',
    filters: [{ type: 'period' }, { type: 'search', key: 'q', placeholder: 'Responsável, observação…', text: (m) => { const a = db.get('animals', m.animal_id); return `${a ? `${a.name} ${a.tag} ${S.animalCode(a)}` : ''} ${m.responsible || ''} ${m.notes || ''}`; } },
      { type: 'select', key: 'kind', label: 'Medição', options: [['fazenda', 'Fazenda'], ['coleta', 'Coleta'], ['vaca', 'Antigos, por vaca']], match: (m, v) => kindOf(m) === v },
      { type: 'select', key: 'shift', label: 'Ordenha', options: [['manha', 'Manhã'], ['tarde', 'Tarde'], ['noite', 'Noite']], match: (m, v) => m.shift === v }],
    rows: (st) => db.where('milk_production', m => inRange(m.date, rangeOf(st))),
    defaultSort: { key: 'date', dir: 'desc' },
    columns: [
      { key: 'date', label: 'Data', text: (m) => fmtDate(m.date), render: (m) => fmtDate(m.date) },
      { key: 'shift', label: 'Medição', text: (m) => shiftLabel(m.shift), render: (m) => badge(shiftLabel(m.shift), m.shift === 'coleta' ? 'green' : m.shift === 'manha' ? 'gold' : m.shift === 'noite' ? 'neutral' : 'blue') },
      { key: 'animal', label: 'Origem', value: (m) => m.animal_id ? S.animalName(db.get('animals', m.animal_id)) : '', text: (m) => m.animal_id ? S.animalLabel(db.get('animals', m.animal_id)) : St.isCollection(m) ? 'Coleta' : 'Total da fazenda', render: (m) => m.animal_id ? animalLink(m.animal_id) : St.isCollection(m) ? 'Coleta' : 'Total da fazenda' },
      { key: 'liters', label: 'Litros', align: 'right', value: (m) => num(m.liters), render: (m) => `<b>${fmtNum(m.liters)}</b>` },
      { key: 'responsible', label: 'Responsável', hideSm: true }, { key: 'notes', label: 'Observação', hideSm: true },
    ],
    summary: (rows) => { const farm = rows.filter(r => !St.isCollection(r)), col = rows.filter(St.isCollection); const days = new Set(farm.map(r => r.date)).size; const tot = sum(farm, r => r.liters); return sumBox([['Fazenda mediu', `${fmtNum(tot)} L`], ['Dias', fmtNum(days, 0)], ['Média por dia', `${fmtNum(days ? tot / days : 0)} L`], ['Coleta informou', `${fmtNum(sum(col, r => r.liters))} L`]]); },
    onRowClick: can('milk.edit') ? (m) => F.milkForm(m.id) : (m) => { if (m.animal_id) location.hash = `#/animal/${m.animal_id}?tab=producao`; },
  });
}

export function byAnimal(el) {
  listPage(el, {
    id: 'milk-animal', title: 'Produção por animal', sub: 'Lançamentos antigos, de quando o leite era registrado por vaca. Hoje o leite é lançado pelo total de cada ordenha.',
    defaultPeriod: '30d',
    filters: [{ type: 'period' }, { type: 'search', key: 'q', text: (r) => `${r.animal?.name} ${r.animal?.tag} ${S.animalCode(r.animal)}` }],
    rows: (st) => {
      const r = rangeOf(st), prev = previousRange(r);
      const pm = new Map(St.milkByAnimal(prev).map(x => [x.animal_id, x]));
      return St.milkByAnimal(r).map(x => ({ ...x, prevAvg: pm.get(x.animal_id)?.avg || 0 }));
    },
    defaultSort: { key: 'total', dir: 'desc' },
    columns: [
      { key: 'rank', label: '#', sortable: false, render: (r) => '', export: false },
      { key: 'animal', label: 'Animal', value: (r) => S.animalName(r.animal), text: (r) => S.animalLabel(r.animal), render: (r) => animalLink(r.animal_id) },
      { key: 'status', label: 'Situação', value: (r) => r.animal?.status, hideSm: true },
      { key: 'total', label: 'Total', align: 'right', value: (r) => r.total, render: (r) => `<b>${fmtNum(r.total)} L</b>` },
      { key: 'days', label: 'Dias', align: 'right', value: (r) => r.days },
      { key: 'avg', label: 'Média/dia', align: 'right', value: (r) => r.avg, render: (r) => `${fmtNum(r.avg)} L` },
      { key: 'var', label: 'vs período anterior', align: 'right', value: (r) => r.prevAvg ? (r.avg - r.prevAvg) / r.prevAvg * 100 : null, render: (r) => r.prevAvg ? `<span class="${r.avg >= r.prevAvg ? 'delta-up' : 'delta-down'}">${r.avg >= r.prevAvg ? '▲' : '▼'} ${fmtNum(Math.abs((r.avg - r.prevAvg) / r.prevAvg * 100), 0)}%</span>` : '—', hideSm: true },
    ],
    summary: (rows) => sumBox([['Animais', fmtNum(rows.length, 0)], ['Total', `${fmtNum(sum(rows, r => r.total))} L`], ['Média geral', `${fmtNum(rows.length ? sum(rows, r => r.avg) / rows.length : 0)} L/dia`], ['Maior produção', rows[0] ? `${esc(S.animalName(rows.slice().sort((a, b) => b.avg - a.avg)[0].animal))}` : '—']]),
    onRowClick: (r) => { location.hash = `#/animal/${r.animal_id}?tab=producao`; },
  });
  // numeração do ranking após renderizar
  const obs = () => $$('tbody tr', el).forEach((tr, i) => { const td = tr.querySelector('td'); if (td && !td.classList.contains('empty')) td.textContent = i + 1; });
  obs(); new MutationObserver(obs).observe($('.table-host', el), { childList: true });
}

export function panel(el) {
  const st = pageState('milk-panel', { period: '30d', cmp: 'prev' });
  const t = today(), d = new Date();
  const P = (from, to) => St.milkTotal({ from, to });
  const monthStart = `${monthKey(t)}-01`;
  const lastM = { from: toISODate(new Date(d.getFullYear(), d.getMonth() - 1, 1)), to: toISODate(new Date(d.getFullYear(), d.getMonth(), 0)) };
  const sem = periodRange('semester'), year = periodRange('year');
  el.innerHTML = `${pageHead('Produção da fazenda', 'Painel geral e comparação de períodos.')}
    <div class="stats">
      ${statCard({ label: 'Hoje', value: `${fmtNum(P(t, t))} L`, icon: 'droplet', tone: 'blue' })}
      ${statCard({ label: 'Ontem', value: `${fmtNum(P(addDays(t, -1), addDays(t, -1)))} L`, icon: 'droplet', tone: 'blue' })}
      ${statCard({ label: 'Últimos 7 dias', value: `${fmtNum(P(addDays(t, -6), t))} L`, sub: `média ${fmtNum(P(addDays(t, -6), t) / 7)} L/dia`, icon: 'milk', tone: 'blue' })}
      ${statCard({ label: 'Mês atual', value: `${fmtNum(P(monthStart, t))} L`, sub: `${d.getDate()} dias`, icon: 'calendar', tone: 'green' })}
      ${statCard({ label: 'Mês anterior', value: `${fmtNum(P(lastM.from, lastM.to))} L`, icon: 'calendar', tone: 'green' })}
      ${statCard({ label: 'Semestre', value: `${fmtNum(P(sem.from, sem.to), 0)} L`, icon: 'chart', tone: 'gold' })}
      ${statCard({ label: 'Ano', value: `${fmtNum(P(year.from, year.to), 0)} L`, icon: 'chart', tone: 'gold' })}
    </div>
    <div class="card" style="margin-bottom:16px"><div class="card-head"><h3>${icon('chart', 18)} Comparar períodos</h3><div class="period">${periodSelect(st)} <span class="muted">comparar com</span> <select class="input" id="cmp"><option value="prev" ${st.cmp === 'prev' ? 'selected' : ''}>Período anterior</option><option value="year" ${st.cmp === 'year' ? 'selected' : ''}>Mesmo período do ano passado</option></select></div></div>
      <div id="cmp-sum"></div><div class="chart-box"><canvas id="c-cmp"></canvas></div></div>
    <div class="card"><div class="card-head"><h3>${icon('milk', 18)} Produção mensal — últimos 12 meses</h3></div><div class="chart-box"><canvas id="c-12"></canvas></div></div>`;
  const draw = () => {
    const r = rangeOf(st);
    const len = diffDays(r.from, r.to);
    const c = st.cmp === 'year' ? { from: addDays(r.from, -364), to: addDays(r.to, -364) } : previousRange(r);
    const a = St.milkByDay(r), b = St.milkByDay(c);
    const ta = sum(a, x => x.liters), tb = sum(b, x => x.liters);
    const pct = tb ? (ta - tb) / tb * 100 : null;
    $('#cmp-sum', el).innerHTML = sumBox([[`Atual (${periodLabel(r)})`, `${fmtNum(ta)} L`], [`Comparação (${periodLabel(c)})`, `${fmtNum(tb)} L`], ['Diferença', `${ta - tb >= 0 ? '+' : ''}${fmtNum(ta - tb)} L ${pct == null ? '' : `<span class="${pct >= 0 ? 'delta-up' : 'delta-down'}">(${pct >= 0 ? '▲' : '▼'} ${fmtNum(Math.abs(pct), 1)}%)</span>`}`], ['Média/dia atual', `${fmtNum(ta / (len + 1))} L`], ['Média por vaca/dia', `${fmtNum(St.milkAvgPerAnimal(r))} L`]]);
    chart($('#c-cmp', el), { type: 'line', data: { labels: a.map((x, i) => `Dia ${i + 1}`), datasets: [
      { label: 'Período atual', data: a.map(x => x.liters), borderColor: COLORS.blue, backgroundColor: 'rgba(62,111,166,.1)', fill: true, tension: .25, pointRadius: 1.5 },
      { label: 'Comparação', data: b.map(x => x.liters), borderColor: COLORS.gray, borderDash: [5, 4], tension: .25, pointRadius: 0 }] },
      options: { plugins: { tooltip: { callbacks: { title: (it) => `${fmtDate(a[it[0].dataIndex]?.date)} × ${fmtDate(b[it[0].dataIndex]?.date)}` } } } } });
  };
  bindPeriod(el, st, draw);
  $('#cmp', el).onchange = (e) => { st.cmp = e.target.value; draw(); };
  draw();
  const m12 = St.milkByMonth({ from: addDays(`${monthKey(t)}-01`, -334), to: t });
  chart($('#c-12', el), { type: 'bar', data: { labels: m12.map(x => fmtMonthShort(x.month)), datasets: [{ label: 'Litros', data: m12.map(x => x.liters), backgroundColor: COLORS.blue, borderRadius: 4 }] } });
}
