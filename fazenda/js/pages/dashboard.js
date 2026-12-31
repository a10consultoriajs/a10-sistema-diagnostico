// TELA DE INÍCIO — primeira tela após o login. Todos os números vêm dos registros reais.
import * as db from '../db.js';
import * as St from '../stats.js';
import { can } from '../auth.js';
import { icon, $, $$, statCard, chart, COLORS, SERIES, pageHead, toast } from '../ui.js';
import { esc, fmtNum, fmtMoney, fmtHours, today, addDays, diffDays, previousRange, periodLabel, fmtDate, fmtMonthShort, monthsOf, num } from '../util.js';
import { stockValue, lowStock } from '../services.js';
import { computeAlerts, openAlerts } from '../alerts.js';
import { pageState, periodSelect, bindPeriod, rangeOf } from './common.js';
import * as F from '../forms.js';

const ORDER_KEY = 'home_cards_order';
const keyOf = (html) => (html.match(/class="stat-label">([^<]*)</) || [, html])[1];
const pct = (a, b) => b ? ((a - b) / b) * 100 : null;
const delta = (a, b, unit = '') => { const p = pct(a, b); return p == null ? '' : `<span class="${p >= 0 ? 'delta-up' : 'delta-down'}">${p >= 0 ? '▲' : '▼'} ${fmtNum(Math.abs(p), 0)}%</span> vs período anterior`; };

export function render(el) {
  const st = pageState('dash', { period: '30d' });
  // Atalhos do leite no topo: os lançamentos mais usados do dia a dia, em botões grandes
  const shortcuts = can('milk.edit') ? `<div class="home-quick">
      <a class="home-btn" href="#/leite/lancar"><span class="hb-ico">${icon('milk', 30)}</span><span><b>Lançamento do leite</b><small>Retirada: período, horário e litros</small></span></a>
      <button type="button" class="home-btn" data-act="coleta"><span class="hb-ico">${icon('truck', 30)}</span><span><b>Coleta de leite</b><small>Saída: litros que a coleta levou</small></span></button>
    </div>` : '';
  el.innerHTML = `<div class="page-head"><div><h1>Tela de início</h1></div></div>
    ${shortcuts}
    <div class="home-stats-head"><p class="muted" id="d-range"></p><div class="page-actions">${periodSelect(st)}</div></div>
    <div id="d-body"></div>`;
  const cb = $('[data-act=coleta]', el); if (cb) cb.onclick = () => F.collectionForm();
  bindPeriod(el, st, () => draw(el, st));
  draw(el, st);
}

// Quadros de números da Tela de início (o mesmo visual é usado em Ordem da tela de início)
function buildCards(st) {
  const r = rangeOf(st), prev = previousRange(r), t = today();
  const h = St.herdCounts();
  const births = St.birthsIn(r).length, deaths = St.deathsIn(r).length;
  const milkToday = St.milkTotal({ from: t, to: t }), milkYest = St.milkTotal({ from: addDays(t, -1), to: addDays(t, -1) });
  const milkP = St.milkTotal(r), milkPrev = St.milkTotal(prev);
  const avg = St.milkAvgPerAnimal(r);
  const fProd = St.feedProduced(r), fDist = St.feedDistributed(r);
  const hours = St.machineHours(r);
  const emps = db.count('employees', e => e.status !== 'Desligado');
  const low = lowStock().length;
  const cards = [];
  if (can('milk.view')) cards.push(
    statCard({ label: 'Leite hoje', value: `${fmtNum(milkToday)} L`, sub: `ontem ${fmtNum(milkYest)} L`, icon: 'droplet', tone: 'blue', href: '#/leite/painel?p=today' }),
    statCard({ label: 'Média por vaca', value: `${fmtNum(avg)} L/dia`, sub: `${fmtNum(milkP)} L no período · ${delta(milkP, milkPrev)}`, icon: 'milk', tone: 'blue', href: `#/leite/painel?p=${['all', 'lastyear', 'custom'].includes(st.period) ? '30d' : st.period}` }));
  if (can('herd.view')) cards.push(
    statCard({ label: 'Total de animais', value: fmtNum(h.total, 0), sub: `${fmtNum(h.females, 0)} fêmeas · ${fmtNum(h.males, 0)} machos ativos`, icon: 'cow', href: '#/rebanho/animais' }),
    statCard({ label: 'Animais ativos', value: fmtNum(h.active, 0), sub: `${fmtNum(h.total - h.active, 0)} fora do rebanho${h.discarded ? ` (${fmtNum(h.discarded, 0)} descarte)` : ''}`, icon: 'check', href: '#/rebanho/animais' }),
    statCard({ label: 'Lactação', value: fmtNum(h.producing, 0), sub: `vacas em lactação · ${fmtNum(h.dry, 0)} ${h.dry === 1 ? 'vaca seca' : 'vacas secas'}`, icon: 'milk', tone: 'blue', href: '#/rebanho/animais' }),
    statCard({ label: 'Prenhas', value: fmtNum(h.pregnant, 0), sub: `${fmtNum(h.pregnantCows, 0)} ${h.pregnantCows === 1 ? 'vaca' : 'vacas'} · ${fmtNum(h.pregnantHeifers, 0)} ${h.pregnantHeifers === 1 ? 'novilha' : 'novilhas'}`, icon: 'heart', tone: 'rose', href: '#/rebanho/reproducao' }),
    statCard({ label: 'Nascimentos', value: fmtNum(births, 0), sub: 'no período', icon: 'star', tone: 'gold', href: '#/rebanho/nascimentos' }),
    statCard({ label: 'Mortalidade', value: fmtNum(deaths, 0), sub: h.active ? `${fmtNum(deaths / (h.active + deaths) * 100, 1)}% do rebanho` : 'no período', icon: 'trendDown', tone: 'rose', href: '#/rebanho/mortalidade' }));
  if (can('feed.view')) cards.push(
    statCard({ label: 'Ração produzida', value: `${fmtNum(fProd, 0)} kg`, sub: `${St.batchesIn(r).length} lotes no período`, icon: 'factory', tone: 'gold', href: '#/racao/lotes' }),
    statCard({ label: 'Ração distribuída', value: `${fmtNum(fDist, 0)} kg`, sub: `${fmtNum(St.feedPerAnimal(r), 2)} kg/animal · saldo ${fmtNum(St.feedBalance(), 0)} kg`, icon: 'truck', tone: 'gold', href: '#/racao/distribuicao' }));
  if (can('inventory.view')) cards.push(statCard({ label: 'Estoque', value: can('inventory.cost') ? fmtMoney(stockValue()) : `${db.count('inventory', p => p.active !== false)} itens`, sub: low ? `<span class="delta-down">${low} abaixo do mínimo</span>` : 'nenhum item abaixo do mínimo', icon: 'package', tone: low ? 'rose' : 'brown', href: low ? '#/estoque/minimo' : '#/estoque/produtos' }));
  if (can('employees.view') || can('payroll.view')) cards.push(statCard({ label: 'Funcionários ativos', value: fmtNum(emps, 0), sub: 'cadastrados e ativos', icon: 'users', tone: 'brown', href: '#/funcionarios/cadastro' }));
  if (can('machines.view')) cards.push(statCard({ label: 'Horas de máquinas', value: fmtHours(hours), sub: `${St.servicesIn(r).length} serviços no período`, icon: 'tractor', tone: 'brown', href: '#/maquinas/horas' }));

  return { cards, milkP };
}

function draw(el, st) {
  const r = rangeOf(st), prev = previousRange(r), t = today();
  $('#d-range', el).textContent = `Período: ${periodLabel(r)}`;
  const { cards, milkP } = buildCards(st);
  const alerts = can('alerts.view') ? openAlerts(computeAlerts()).filter(a => a.state === 'novo').slice(0, 5) : [];
  const long = diffDays(r.from, r.to) > 62;
  const body = $('#d-body', el);
  // Ordem dos quadros: escolhida no menu "Ordem da tela de início" e guardada nas configurações da fazenda (vale para todos)
  const saved = db.setting(ORDER_KEY, []) || [];
  const pos = (k) => { const i = saved.indexOf(k); return i < 0 ? 1e6 : i; };
  const items = cards.map((html, i) => ({ key: keyOf(html), html, i })).sort((a, b) => pos(a.key) - pos(b.key) || a.i - b.i);
  const statsHTML = `<div class="stats">${items.map(it => it.html).join('')}</div>`;
  body.innerHTML = `${statsHTML}
    ${alerts.length ? `<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>${icon('bell', 18)} Alertas</h3><a href="#/alertas" class="small">Ver todos</a></div>${alerts.map(a => `<a class="alert-item alert-${a.severity}" href="${a.link || '#/alertas'}" style="color:inherit;text-decoration:none"><div class="a-ico">${icon('alert', 18)}</div><div><div class="a-title">${esc(a.title)}</div><div class="muted small">${esc(a.message)}</div></div></a>`).join('')}</div>` : ''}
    <div class="grid g2">
      ${can('milk.view') ? `<div class="card"><div class="card-head"><h3>${icon('milk', 18)} Produção de leite ${long ? 'por mês' : 'por dia'}</h3><span class="muted small">${fmtNum(milkP)} L</span></div><div class="chart-box"><canvas id="c-milk"></canvas></div></div>
      <div class="card"><div class="card-head"><h3>${icon('droplet', 18)} Produção média por vaca</h3><span class="muted small">litros/vaca/dia</span></div><div class="chart-box"><canvas id="c-avg"></canvas></div></div>` : ''}
      ${can('herd.view') ? `<div class="card"><div class="card-head"><h3>${icon('cow', 18)} Evolução do rebanho</h3><span class="muted small">últimos 12 meses</span></div><div class="chart-box"><canvas id="c-herd"></canvas></div></div>
      <div class="card"><div class="card-head"><h3>${icon('star', 18)} Nascimentos × mortalidade</h3><span class="muted small">por mês</span></div><div class="chart-box"><canvas id="c-bd"></canvas></div></div>` : ''}
      ${can('feed.view') ? `<div class="card"><div class="card-head"><h3>${icon('wheat', 18)} Ração: produção × consumo</h3><span class="muted small">kg</span></div><div class="chart-box"><canvas id="c-feed"></canvas></div></div>` : ''}
      ${can('machines.view') ? `<div class="card"><div class="card-head"><h3>${icon('tractor', 18)} Horas trabalhadas por máquina</h3><span class="muted small">no período</span></div><div class="chart-box"><canvas id="c-mach"></canvas></div></div>` : ''}
    </div>`;

  if (can('milk.view')) {
    if (long) { const m = St.milkByMonth(r); chart($('#c-milk', el), { type: 'bar', data: { labels: m.map(x => fmtMonthShort(x.month)), datasets: [{ label: 'Litros', data: m.map(x => x.liters), backgroundColor: COLORS.blue, borderRadius: 4 }] } }); }
    else { const m = St.milkByDay(r); chart($('#c-milk', el), { type: 'bar', data: { labels: m.map(x => fmtDate(x.date).slice(0, 5)), datasets: [{ label: 'Litros', data: m.map(x => x.liters), backgroundColor: COLORS.blue, borderRadius: 4 }] } }); }
    const days = long ? null : St.milkByDay(r).map(x => x.date);
    const avgData = long ? monthsOf(r).map(mk => ({ l: fmtMonthShort(mk), v: St.milkAvgPerAnimal({ from: `${mk}-01`, to: `${mk}-31` }) }))
      : days.map(d => ({ l: fmtDate(d).slice(0, 5), v: St.milkAvgPerAnimal({ from: d, to: d }) }));
    chart($('#c-avg', el), { type: 'line', data: { labels: avgData.map(x => x.l), datasets: [{ label: 'L/vaca', data: avgData.map(x => x.v || null), borderColor: COLORS.green, backgroundColor: 'rgba(46,107,63,.12)', fill: true, tension: .3, pointRadius: 2 }] } });
  }
  if (can('herd.view')) {
    const ev = St.herdEvolution(12);
    chart($('#c-herd', el), { type: 'line', data: { labels: ev.map(x => fmtMonthShort(x.month)), datasets: [{ label: 'Animais', data: ev.map(x => x.count), borderColor: COLORS.green, backgroundColor: 'rgba(46,107,63,.12)', fill: true, tension: .3 }] }, options: { scales: { y: { beginAtZero: false, ticks: { precision: 0 } } } } });
    const bdRange = long ? r : { from: addDays(t, -364), to: t };
    const bd = St.birthsDeathsByMonth(bdRange);
    chart($('#c-bd', el), { type: 'bar', data: { labels: bd.map(x => fmtMonthShort(x.month)), datasets: [{ label: 'Nascimentos', data: bd.map(x => x.births), backgroundColor: COLORS.green, borderRadius: 4 }, { label: 'Mortes', data: bd.map(x => x.deaths), backgroundColor: COLORS.rose, borderRadius: 4 }] }, options: { scales: { y: { ticks: { precision: 0 } } } } });
  }
  if (can('feed.view')) {
    const p = St.feedByDay(r, 'prod'), dd = St.feedByDay(r, 'dist');
    chart($('#c-feed', el), { type: 'bar', data: { labels: p.map(x => fmtDate(x.date).slice(0, 5)), datasets: [{ label: 'Produzida', data: p.map(x => x.kg), backgroundColor: COLORS.gold, borderRadius: 3 }, { label: 'Distribuída', data: dd.map(x => x.kg), backgroundColor: COLORS.brown, borderRadius: 3 }] } });
  }
  if (can('machines.view')) {
    const hm = St.hoursByMachine(r);
    chart($('#c-mach', el), { type: 'bar', data: { labels: hm.map(x => x.machine?.name || '?'), datasets: [{ label: 'Horas', data: hm.map(x => x.hours), backgroundColor: SERIES.slice(0, hm.length), borderRadius: 4 }] }, options: { indexAxis: 'y', scales: { x: { beginAtZero: true, grid: { color: 'rgba(0,0,0,0.06)' } }, y: { grid: { display: false } } } } });
  }
}

// ORDEM DA TELA DE INÍCIO — menu lateral, entre Alertas e Configurações. Mostra os quadros iguais aos da Tela de início;
// toque, segure e arraste cada quadro (pela alça ⠿ no celular, ou com o mouse em qualquer parte) até o lugar desejado.
// A ordem fica nas configurações da fazenda (vai para o servidor) e vale para todos os usuários e aparelhos.
export const CARD_LABELS = ['Leite hoje', 'Média por vaca', 'Total de animais', 'Animais ativos', 'Lactação', 'Prenhas', 'Nascimentos', 'Mortalidade', 'Ração produzida', 'Ração distribuída', 'Estoque', 'Funcionários ativos', 'Horas de máquinas'];
export function order(el) {
  if (!can('settings.edit')) { el.innerHTML = '<div class="card empty-state">Somente quem pode mudar as configurações organiza a Tela de início.</div>'; return; }
  const st = pageState('dash', { period: '30d' });
  const { cards } = buildCards(st);
  const byKey = new Map(cards.map(html => [keyOf(html), html]));
  const saved = db.setting(ORDER_KEY, []) || [];
  const pos = (k) => { const i = saved.indexOf(k); return i < 0 ? 1e6 : i; };
  const sorted = (list) => list.map((k, i) => ({ k, i })).sort((a, b) => pos(a.k) - pos(b.k) || a.i - b.i).map(x => x.k);
  let keys = sorted([...byKey.keys()]);
  el.innerHTML = `${pageHead('Ordem da tela de início', 'Toque e segure a alça ⠿ de um quadro e arraste até o lugar que quiser. No computador, dá para arrastar o quadro inteiro com o mouse. Depois toque em Salvar ordem.')}
    <div data-hold><div class="stats ord-grid" id="ord-grid"></div>
      <div class="ord-foot"><button type="button" class="btn btn-ghost" id="ord-reset">Voltar à ordem padrão</button><button type="button" class="btn btn-primary btn-lg" id="ord-save">${icon('check', 18)} Salvar ordem</button></div>
      <p class="muted small">A ordem vale para todos os usuários e aparelhos.</p></div>`;
  const hold = $('[data-hold]', el), grid = $('#ord-grid', el);
  const draw = () => {
    grid.innerHTML = keys.map((k, i) => `<div class="ord-tile" data-key="${esc(k)}"><div class="ord-card">${byKey.get(k)}</div>
      <button type="button" class="ord-grip" aria-label="Arrastar ${esc(k)}">⠿</button>
      <div class="ord-arrows"><button type="button" class="ord-ar" data-mv="-1" ${i === 0 ? 'disabled' : ''} aria-label="Mover ${esc(k)} para antes">◀</button><span class="ord-n">${i + 1}</span><button type="button" class="ord-ar" data-mv="1" ${i === keys.length - 1 ? 'disabled' : ''} aria-label="Mover ${esc(k)} para depois">▶</button></div></div>`).join('');
    $$('.ord-ar', grid).forEach(b => { b.onclick = () => { const i = keys.indexOf(b.closest('.ord-tile').dataset.key), j = i + Number(b.dataset.mv); if (j < 0 || j >= keys.length) return; [keys[i], keys[j]] = [keys[j], keys[i]]; hold.classList.add('dirty'); draw(); }; });
  };
  const fromDom = () => { keys = $$('.ord-tile', grid).map(t => t.dataset.key); };

  // Arrastar (toque, caneta ou mouse) com Pointer Events
  let drag = null;
  const startDrag = (e, tile) => {
    const r = tile.getBoundingClientRect();
    const ph = document.createElement('div'); ph.className = 'ord-ph'; ph.style.height = `${r.height}px`;
    tile.after(ph);
    tile.classList.add('dragging');
    Object.assign(tile.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, zIndex: 500 });
    drag = { tile, ph, dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId, scroll: 0 };
    tile.setPointerCapture?.(e.pointerId);
    hold.classList.add('dirty');
  };
  const place = (x, y) => {
    drag.tile.style.left = `${x - drag.dx}px`; drag.tile.style.top = `${y - drag.dy}px`;
    // O quadro arrastado fica debaixo do dedo: some dele por um instante para achar o quadro de baixo
    drag.tile.style.visibility = 'hidden';
    const under = document.elementFromPoint(x, y)?.closest('.ord-tile, .ord-ph');
    drag.tile.style.visibility = '';
    if (!under || under === drag.ph || under === drag.tile || !grid.contains(under)) return;
    const r = under.getBoundingClientRect();
    const before = (y < r.top + r.height / 2) || (y < r.bottom && x < r.left + r.width / 2);
    under[before ? 'before' : 'after'](drag.ph);
  };
  const autoScroll = () => {
    if (!drag) return;
    if (drag.scroll) window.scrollBy(0, drag.scroll);
    requestAnimationFrame(autoScroll);
  };
  const endDrag = () => {
    if (!drag) return;
    const { tile, ph } = drag;
    tile.classList.remove('dragging'); tile.removeAttribute('style');
    ph.replaceWith(tile);
    drag = null; fromDom(); draw();
  };
  grid.addEventListener('pointerdown', (e) => {
    const tile = e.target.closest('.ord-tile'); if (!tile || e.target.closest('.ord-ar')) return;
    const onGrip = !!e.target.closest('.ord-grip');
    if (!onGrip && e.pointerType !== 'mouse') return; // no celular, o resto do quadro continua rolando a página
    if (e.button > 0) return;
    e.preventDefault(); startDrag(e, tile); requestAnimationFrame(autoScroll);
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    drag.scroll = e.clientY < 70 ? -12 : e.clientY > window.innerHeight - 70 ? 12 : 0;
    place(e.clientX, e.clientY);
  }, { passive: false });
  // iPhone: segura a rolagem da página enquanto arrasta pela alça
  grid.addEventListener('touchstart', (e) => { if (e.target.closest('.ord-grip')) e.preventDefault(); }, { passive: false });
  window.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
  window.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.id) endDrag(); });
  window.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.id) endDrag(); });

  $('#ord-reset', el).onclick = () => { keys = [...byKey.keys()]; hold.classList.add('dirty'); draw(); };
  $('#ord-save', el).onclick = () => { hold.classList.remove('dirty'); db.setSetting(ORDER_KEY, [...keys, ...saved.filter(k => !keys.includes(k))]); toast('Ordem da Tela de início salva.'); location.hash = '#/dashboard'; };
  draw();
}
