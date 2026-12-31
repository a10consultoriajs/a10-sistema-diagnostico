// PRODUÇÃO DE LEITE — registro, histórico, produção por animal e painel da fazenda.
import * as db from '../db.js';
import * as S from '../services.js';
import * as F from '../forms.js';
import * as St from '../stats.js';
import { can } from '../auth.js';
import { icon, $, $$, badge, mountTable, chart, COLORS, pageHead, statCard, mountCombo, sourceOptions, toast } from '../ui.js';
import { currentUser } from '../auth.js';
import { esc, nowTime, fmtDate, fmtNum, today, addDays, inRange, sum, groupBy, num, periodRange, previousRange, periodLabel, PERIODS, fmtMonthShort, fmtMonth, diffDays, monthKey, addMonthKey, toISODate } from '../util.js';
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
  el.innerHTML = `${pageHead('Registrar produção', 'O leite é lançado pelo total de cada ordenha: manhã, tarde e noite. Dá para lançar dias anteriores trocando a data.')}
    <div class="qgrid" style="margin-bottom:18px">
      ${can('milk.edit') ? `<button class="qtile" data-go="day"><span class="qi">${icon('milk', 26)}</span><b>Lançamento do leite</b><span>Período, horário e litros</span></button>
      <button class="qtile" data-go="col"><span class="qi">${icon('truck', 26)}</span><b>Medição da coleta</b><span>Litros que a coleta informou</span></button>` : ''}
    </div>
    <div class="stats">
      ${statCard({ label: 'Hoje — manhã', value: `${fmtNum(day.manha)} L`, icon: 'milk', tone: 'blue' })}
      ${statCard({ label: 'Hoje — tarde', value: `${fmtNum(day.tarde)} L`, icon: 'milk', tone: 'blue' })}
      ${statCard({ label: 'Hoje — noite', value: `${fmtNum(day.noite)} L`, icon: 'milk', tone: 'blue' })}
      ${statCard({ label: 'Total do dia', value: `${fmtNum(day.total)} L`, sub: `ontem ${fmtNum(yest)} L${cows ? ` · ${fmtNum(day.total / cows)} L por vaca (${fmtNum(cows, 0)} em lactação)` : ''}`, icon: 'droplet', tone: 'green' })}
      ${chk ? statCard({ label: `Última coleta — ${fmtDate(chk.date)}`, value: `${fmtNum(chk.collected)} L`, sub: `fazenda ${fmtNum(chk.farm)} L · ${diffText(chk.diff)}`, icon: 'truck', tone: Math.abs(chk.diff) < 0.005 ? 'green' : 'gold', href: '#/leite/coleta' }) : ''}
    </div>
    <div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Lançamentos de hoje</h3><a href="#/leite/historico" class="small">Ver todos os dias</a></div><div id="today-t"></div></div>
    <div class="card"><div class="card-head"><h3>Últimos 7 dias</h3><span class="muted small">toque num dia para lançar ou corrigir</span></div><div id="week-t"></div></div>`;
  $('[data-go=day]', el) && ($('[data-go=day]', el).onclick = () => { location.hash = '#/leite/lancar'; });
  $('[data-go=col]', el) && ($('[data-go=col]', el).onclick = () => F.collectionForm());
  mountTable($('#today-t', el), {
    id: 'milk-today-lines', rows: db.where('milk_production', m => m.date === t), columns: LINE_COLS, defaultSort: { key: 'date', dir: 'desc' },
    empty: 'Nenhum leite lançado hoje.', onRowClick: can('milk.edit') ? (m) => F.milkForm(m.id) : null,
  });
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

// LANÇAMENTO DO LEITE — tela própria: período em cima, horário, calculadora grande para os litros,
// responsável e observação. Cada Salvar é um lançamento (o mesmo período pode ter mais de um; os litros somam).
const PERIODS3 = [['manha', 'Manhã'], ['tarde', 'Tarde'], ['noite', 'Noite']];
const shiftNow = () => { const h = new Date().getHours(); return h < 12 ? 'manha' : h < 18 ? 'tarde' : 'noite'; };
export function launch(el, { query = {} } = {}) {
  if (!can('milk.edit')) { el.innerHTML = '<div class="card empty-state">Sem permissão para lançar leite.</div>'; return; }
  const date0 = query.data && query.data <= today() ? query.data : today();
  const st = { date: date0, shift: shiftNow(), time: nowTime(), liters: '', responsible: currentUser()?.name || '', notes: '' };
  const dayTotals = (d) => { const m = new Map(); for (const x of db.where('milk_production', r => !r.animal_id && r.date === d)) m.set(x.shift, (m.get(x.shift) || 0) + num(x.liters)); return m; };
  el.innerHTML = `<div class="crumbs"><a href="#/rapido">Lançamento rápido</a> › Lançamento do leite</div>
    ${pageHead('Lançamento do leite', 'Escolha o período, informe o horário e digite os litros na calculadora.')}
    <div class="milk-launch" data-hold>
      <div class="card ml-card">
        <div class="ml-lbl">Período</div>
        <div class="ml-periods" role="radiogroup" aria-label="Período">${PERIODS3.map(([k, l]) => `<button type="button" class="ml-period" role="radio" data-s="${k}">${l}<span class="ml-pstate"></span></button>`).join('')}</div>
        <div class="ml-row">
          <label class="ml-field"><span class="ml-lbl">Horário da ordenha</span><input class="input" type="time" id="ml-time"></label>
          <label class="ml-field"><span class="ml-lbl">Data</span><input class="input" type="date" id="ml-date" max="${today()}"></label>
        </div>
        <div class="ml-calc">
          <div class="ml-screen" aria-live="polite"><span id="ml-val">0</span><small>litros</small></div>
          <div class="ml-keys">${['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', 'back'].map(k => `<button type="button" class="ml-key${k === 'back' ? ' ml-back' : ''}" data-k="${k}" aria-label="${k === 'back' ? 'Apagar' : k}">${k === 'back' ? '⌫' : k}</button>`).join('')}</div>
          <button type="button" class="btn btn-ghost btn-sm ml-clear" data-k="clear">Limpar</button>
        </div>
        <div class="ml-field"><span class="ml-lbl">Responsável</span><div id="ml-resp"></div></div>
        <label class="ml-field"><span class="ml-lbl">Observação</span><textarea class="input" id="ml-notes" rows="2" placeholder="Opcional"></textarea></label>
        <div class="form-error" id="ml-err" hidden></div>
        <button type="button" class="btn btn-primary btn-lg ml-save" id="ml-save">${icon('check', 18)} Salvar lançamento</button>
      </div>
    </div>
    <div class="card" style="margin-top:16px"><div class="card-head"><h3 id="ml-day-title"></h3><a href="#/leite/historico" class="small">Registro do leite</a></div><div id="ml-day"></div></div>`;
  const hold = $('[data-hold]', el), dirty = () => hold.classList.add('dirty');
  const timeI = $('#ml-time', el), dateI = $('#ml-date', el), notesI = $('#ml-notes', el), saveB = $('#ml-save', el), err = $('#ml-err', el);
  timeI.value = st.time; dateI.value = st.date;
  mountCombo($('#ml-resp', el), { options: () => sourceOptions('person'), value: st.responsible, allowFree: true, placeholder: 'Quem tirou o leite', onSelect: (v) => { st.responsible = v || ''; dirty(); } });
  const draw = () => {
    const t = dayTotals(st.date);
    $$('.ml-period', el).forEach(b => { const k = b.dataset.s, on = k === st.shift; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); $('.ml-pstate', b).textContent = t.get(k) ? `${fmtNum(t.get(k))} L lançado` : 'a lançar'; });
    $('#ml-val', el).textContent = st.liters || '0';
    $('#ml-day-title', el).textContent = st.date === today() ? 'Lançamentos de hoje' : `Lançamentos de ${fmtDate(st.date)}`;
    mountTable($('#ml-day', el), { id: 'milk-launch-day', rows: db.where('milk_production', x => x.date === st.date), columns: LINE_COLS, defaultSort: { key: 'date', dir: 'desc' }, empty: 'Nenhum leite lançado neste dia.', onRowClick: (x) => F.milkForm(x.id) });
  };
  const press = (k) => {
    let v = st.liters;
    if (k === 'clear') v = '';
    else if (k === 'back') v = v.slice(0, -1);
    else if (k === ',') { if (!v.includes(',')) v = (v || '0') + ','; }
    else { if (v === '0') v = ''; const dec = v.split(',')[1]; if (v.replace(',', '').length < 7 && !(dec && dec.length >= 2)) v += k; }
    st.liters = v; dirty(); err.hidden = true; $('#ml-val', el).textContent = v || '0';
  };
  $$('[data-k]', el).forEach(b => { b.onclick = () => press(b.dataset.k); });
  $$('.ml-period', el).forEach(b => { b.onclick = () => { st.shift = b.dataset.s; err.hidden = true; draw(); }; });
  timeI.oninput = () => { st.time = timeI.value; dirty(); };
  dateI.onchange = () => { if (!dateI.value || dateI.value > today()) { dateI.value = st.date; return; } st.date = dateI.value; err.hidden = true; draw(); };
  notesI.oninput = () => { st.notes = notesI.value; dirty(); };
  // Teclado do computador: números, vírgula/ponto e apagar
  const onKey = (e) => {
    if (!el.isConnected) { window.removeEventListener('keydown', onKey); return; }
    if (document.querySelector('.modal-wrap') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
    if (/^[0-9]$/.test(e.key)) press(e.key); else if (e.key === ',' || e.key === '.') press(','); else if (e.key === 'Backspace') press('back'); else return;
    e.preventDefault();
  };
  window.addEventListener('keydown', onKey);
  saveB.onclick = () => {
    try {
      const r = S.saveMilkEntry({ date: st.date, shift: st.shift, time: st.time, liters: st.liters, responsible: st.responsible, notes: st.notes });
      hold.classList.remove('dirty');
      toast(`Leite da ${shiftLabel(r.shift).toLowerCase()} de ${fmtDate(r.date)} salvo: ${fmtNum(r.liters)} L.`);
      st.liters = ''; st.notes = ''; notesI.value = ''; st.time = nowTime(); timeI.value = st.time;
      draw();
    } catch (e) { err.hidden = false; err.textContent = e.message; }
  };
  draw();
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
// Hora em que o lançamento foi feito (no horário do aparelho)
const hourOf = (m) => { if (m.time) return String(m.time).slice(0, 5); if (!m.created_at) return '—'; const d = new Date(m.created_at); return isNaN(d) ? '—' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const lineSort = (m) => `${m.date} ${hourOf(m)}`;
// Colunas do registro em linha (como uma folha de papel): data, horário, medição, litros, responsável
const LINE_COLS = [
  { key: 'date', label: 'Data', value: lineSort, text: (m) => fmtDate(m.date), render: (m) => fmtDate(m.date) },
  { key: 'hour', label: 'Horário', value: (m) => hourOf(m), text: hourOf, render: hourOf },
  { key: 'shift', label: 'Medição', text: (m) => m.animal_id ? `${shiftLabel(m.shift)} · ${S.animalLabel(db.get('animals', m.animal_id))}` : St.isCollection(m) ? 'Coleta' : `Fazenda · ${shiftLabel(m.shift)}`, render: (m) => badge(St.isCollection(m) ? 'Coleta' : shiftLabel(m.shift), m.shift === 'coleta' ? 'green' : m.shift === 'manha' ? 'gold' : m.shift === 'noite' ? 'neutral' : 'blue') + (m.animal_id ? ` <span class="small">${animalLink(m.animal_id)}</span>` : '') },
  { key: 'liters', label: 'Litros', align: 'right', value: (m) => num(m.liters), text: (m) => fmtNum(m.liters), render: (m) => `<b>${fmtNum(m.liters)} L</b>` },
  { key: 'responsible', label: 'Responsável', value: (m) => m.responsible || '', render: (m) => esc(m.responsible || '—') },
  { key: 'notes', label: 'Observação', hideSm: true, render: (m) => esc(m.notes || '') },
];
export function history(el) {
  listPage(el, {
    id: 'milk-hist', title: 'Registro do leite', sub: 'Um lançamento por linha: data, horário em que foi lançado, medição, litros e responsável. Toque em uma linha para corrigir (a alteração fica registrada na auditoria).',
    actions: can('milk.edit') ? `<button class="btn btn-primary" data-act="new">${icon('plus', 18)} Registrar</button>` : '',
    bindActions: (root) => { const b = $('[data-act=new]', root); if (b) b.onclick = () => F.milkDayForm(); },
    defaultPeriod: '7d',
    filters: [{ type: 'period' }, { type: 'search', key: 'q', placeholder: 'Responsável, observação…', text: (m) => { const a = db.get('animals', m.animal_id); return `${a ? `${a.name} ${a.tag} ${S.animalCode(a)}` : ''} ${m.responsible || ''} ${m.notes || ''}`; } },
      { type: 'select', key: 'kind', label: 'Medição', options: [['fazenda', 'Fazenda'], ['coleta', 'Coleta'], ['vaca', 'Antigos, por vaca']], match: (m, v) => kindOf(m) === v },
      { type: 'select', key: 'shift', label: 'Ordenha', options: [['manha', 'Manhã'], ['tarde', 'Tarde'], ['noite', 'Noite']], match: (m, v) => m.shift === v }],
    rows: (st) => db.where('milk_production', m => inRange(m.date, rangeOf(st))).sort((x, y) => lineSort(y).localeCompare(lineSort(x))),
    defaultSort: { key: 'date', dir: 'desc' },
    columns: LINE_COLS,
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

// PRODUÇÃO DA FAZENDA — um só lugar: escolhe o período em cima e embaixo aparece cada lançamento, como na prancheta.
const PANEL_CHIPS = [['today', 'Hoje'], ['yesterday', 'Ontem'], ['7d', '7 dias'], ['30d', '30 dias'], ['month', 'Este mês'], ['lastmonth', 'Mês anterior'], ['3m', '3 meses'], ['semester', 'Semestre'], ['year', 'Ano']];
const PANEL_KEYS = new Set(PANEL_CHIPS.map(([k]) => k));
const monthRange = (mk) => { const t = today(); const [y, m] = mk.split('-').map(Number); const end = toISODate(new Date(y, m, 0)); return { from: `${mk}-01`, to: end > t ? t : end }; };
export function panel(el, { query = {} } = {}) {
  const st = pageState('milk-panel2', { p: 'today', month: '' });
  if (query.p && PANEL_KEYS.has(query.p)) { st.p = query.p; st.month = ''; }
  if (query.mes && /^\d{4}-\d{2}$/.test(query.mes)) { st.month = query.mes; }
  const t = today();
  const months = [...Array(12)].map((_, i) => addMonthKey(monthKey(t), -i));
  el.innerHTML = `${pageHead('Produção da fazenda', 'Escolha o período. Embaixo aparece cada lançamento do leite, como na prancheta.')}
    <div class="card" style="margin-bottom:16px">
      <div class="lbl" style="margin-bottom:8px">Período</div>
      <div class="pn-chips" id="pn-chips">${PANEL_CHIPS.map(([k, l]) => `<button type="button" class="choice-btn pn-chip" data-p="${k}">${l}</button>`).join('')}</div>
      <label class="pn-month"><span class="lbl">Ou escolha um mês</span>
        <select class="input" id="pn-month"><option value="">—</option>${months.map(mk => `<option value="${mk}">${fmtMonth(mk)}</option>`).join('')}</select></label>
    </div>
    <div class="card" style="margin-bottom:16px"><div class="card-head"><h3 id="pn-title"></h3></div><div id="pn-sum"></div></div>
    <div class="card" style="margin-bottom:16px"><div class="card-head"><h3>${icon('list', 18)} Lançamentos do leite</h3><a href="#/leite/coleta" class="small">Ver a coleta</a></div><div id="pn-lines"></div></div>
    <div class="card"><div class="card-head"><h3>${icon('milk', 18)} Produção mensal — últimos 12 meses</h3></div><div class="chart-box"><canvas id="c-12"></canvas></div></div>`;
  const rangeNow = () => st.month ? monthRange(st.month) : periodRange(st.p);
  const titleNow = (r) => st.month ? fmtMonth(st.month) : `${PANEL_CHIPS.find(([k]) => k === st.p)[1]} · ${periodLabel(r)}`;
  const draw = () => {
    $$('.pn-chip', el).forEach(b => b.classList.toggle('on', !st.month && b.dataset.p === st.p));
    $('#pn-month', el).value = st.month || '';
    const r = rangeNow(), prev = previousRange(r);
    const farm = db.where('milk_production', m => !St.isCollection(m) && inRange(m.date, r));
    const tot = St.milkTotal(r), totPrev = St.milkTotal(prev);
    const days = new Set(farm.map(m => m.date)).size;
    const col = sum(db.where('milk_production', m => St.isCollection(m) && inRange(m.date, r)), m => m.liters);
    const pct = totPrev ? (tot - totPrev) / totPrev * 100 : null;
    $('#pn-title', el).textContent = titleNow(r);
    $('#pn-sum', el).innerHTML = sumBox([
      ['Leite tirado', `${fmtNum(tot)} L`],
      ['Dias lançados', fmtNum(days, 0)],
      ['Média por dia', `${fmtNum(days ? tot / days : 0)} L`],
      ['Média por vaca/dia', `${fmtNum(St.milkAvgPerAnimal(r))} L`],
      ['Coleta informou', `${fmtNum(col)} L`],
      ['Período anterior', `${fmtNum(totPrev)} L ${pct == null ? '' : `<span class="${pct >= 0 ? 'delta-up' : 'delta-down'}">(${pct >= 0 ? '▲' : '▼'} ${fmtNum(Math.abs(pct), 1)}%)</span>`}`],
    ]);
    mountTable($('#pn-lines', el), {
      id: 'milk-panel-lines', rows: farm.sort((x, y) => lineSort(y).localeCompare(lineSort(x))), columns: LINE_COLS, defaultSort: { key: 'date', dir: 'desc' },
      empty: 'Nenhum leite lançado nesse período.', onRowClick: can('milk.edit') ? (m) => F.milkForm(m.id) : null,
    });
  };
  $$('.pn-chip', el).forEach(b => { b.onclick = () => { st.p = b.dataset.p; st.month = ''; draw(); }; });
  $('#pn-month', el).onchange = (e) => { st.month = e.target.value; if (!st.month && !st.p) st.p = 'today'; draw(); };
  draw();
  const m12 = St.milkByMonth({ from: addDays(`${monthKey(t)}-01`, -334), to: t });
  chart($('#c-12', el), { type: 'bar', data: { labels: m12.map(x => fmtMonthShort(x.month)), datasets: [{ label: 'Litros', data: m12.map(x => x.liters), backgroundColor: COLORS.blue, borderRadius: 4 }] } });
}
