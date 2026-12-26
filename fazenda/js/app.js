// Inicialização, login, layout (menu lateral + barra superior), rotas e pesquisa global.
import * as db from './db.js';
import * as auth from './auth.js';
import { ensureDefaults, farm } from './config.js';
import { icon, $, $$, toast, confirmDialog, recoveryCodeHTML, bindRecoveryCode, showRecoveryCodeModal } from './ui.js';
import { esc, normalize, debounce, pad, fmtDate } from './util.js';
import { animalLabel, isActive } from './services.js';
import { computeAlerts, openAlerts } from './alerts.js';
import * as sync from './sync.js';
import { readInvite } from './invite.js';
import { server } from './server.js';
import * as natal from './natal.js';

import * as dashboard from './pages/dashboard.js';
import * as overview from './pages/overview.js';
import * as herd from './pages/herd.js';
import * as animal from './pages/animal.js';
import * as milk from './pages/milk.js';
import * as feed from './pages/feed.js';
import * as machines from './pages/machines.js';
import * as inventory from './pages/inventory.js';
import * as employees from './pages/employees.js';
import * as reports from './pages/reports.js';
import * as alertsPage from './pages/alerts.js';
import * as settings from './pages/settings.js';
import * as quick from './pages/quick.js';

const root = document.getElementById('root');

// ---------- Menu ----------
const MENU = [
  { href: '#/dashboard', label: 'Tela de início', icon: 'dashboard', perm: 'dashboard.view' },
  { href: '#/visao-geral', label: 'Visão geral da fazenda', icon: 'eye', perm: 'dashboard.view' },
  { href: '#/rapido', label: 'Lançamento rápido', icon: 'zap' },
  { label: 'Rebanho', icon: 'cow', perm: 'herd.view', key: 'rebanho', items: [
    ['#/rebanho/animais', 'Animais'], ['#/rebanho/nascimentos', 'Nascimentos'], ['#/rebanho/mortalidade', 'Mortalidade'],
    ['#/rebanho/reproducao', 'Reprodução'], ['#/rebanho/pesagens', 'Pesagens'], ['#/rebanho/saude', 'Saúde / Tratamentos']] },
  { label: 'Produção de leite', icon: 'milk', perm: 'milk.view', key: 'leite', items: [
    ['#/leite/registrar', 'Registrar produção'], ['#/leite/coleta', 'Coleta × fazenda'], ['#/leite/historico', 'Registro do leite'], ['#/leite/painel', 'Painel e comparativos']] },
  { label: 'Ração', icon: 'wheat', perm: 'feed.view', key: 'racao', items: [
    ['#/racao/ingredientes', 'Ingredientes'], ['#/racao/fabricacao', 'Fabricação'], ['#/racao/lotes', 'Lotes'],
    ['#/racao/distribuicao', 'Distribuição'], ['#/racao/estoque', 'Estoque de ração'], ['#/racao/consumo', 'Consumo']] },
  { label: 'Máquinas e serviços', icon: 'tractor', perm: 'machines.view', key: 'maquinas', items: [
    ['#/maquinas/lista', 'Máquinas'], ['#/maquinas/servicos', 'Serviços'], ['#/maquinas/operadores', 'Operadores'],
    ['#/maquinas/horas', 'Horas trabalhadas'], ['#/maquinas/combustivel', 'Combustível'], ['#/maquinas/manutencao', 'Manutenção']] },
  { label: 'Estoque', icon: 'package', perm: 'inventory.view', key: 'estoque', items: [
    ['#/estoque/produtos', 'Produtos'], ['#/estoque/entradas', 'Entradas'], ['#/estoque/saidas', 'Saídas'],
    ['#/estoque/inventario', 'Inventário'], ['#/estoque/minimo', 'Estoque mínimo']] },
  { label: 'Funcionários', icon: 'users', perm: ['employees.view', 'payroll.view'], key: 'funcionarios', items: [
    ['#/funcionarios/cadastro', 'Funcionários', 'employees.view'], ['#/funcionarios/salarios', 'Salários', 'payroll.view'], ['#/funcionarios/vales', 'Vales', 'payroll.view'],
    ['#/funcionarios/descontos', 'Descontos', 'payroll.view'], ['#/funcionarios/pagamentos', 'Pagamentos', 'payroll.view']] },
  { href: '#/relatorios', label: 'Relatórios', icon: 'chart', perm: 'reports.view' },
  { href: '#/alertas', label: 'Alertas', icon: 'bell', perm: 'alerts.view', badge: true },
  { href: '#/inicio-ordem', label: 'Ordem da tela de início', icon: 'list', perm: 'settings.edit' },
  { href: '#/config', label: 'Configurações', icon: 'settings', perm: ['settings.edit', 'users.manage', 'audit.view', 'backup.manage'] },
];
const allowed = (perm) => !perm || [].concat(perm).some(auth.can);

// ---------- Rotas ----------
const ROUTES = [
  ['dashboard', dashboard.render, 'dashboard.view'], ['inicio-ordem', dashboard.order, 'settings.edit'],
  ['visao-geral', overview.render, 'dashboard.view'],
  ['rapido', quick.render],
  ['rebanho/animais', herd.animals, 'herd.view'], ['rebanho/nascimentos', herd.births, 'herd.view'], ['rebanho/mortalidade', herd.deaths, 'herd.view'],
  ['rebanho/reproducao', herd.repro, 'herd.view'], ['rebanho/pesagens', herd.weights, 'herd.view'], ['rebanho/saude', herd.health, 'herd.view'],
  ['rebanho/arvore/:id', animal.treePage, 'herd.view'],
  ['animal/:id', animal.render, 'herd.view'],
  ['leite/registrar', milk.register, 'milk.view'], ['leite/lancar', milk.launch, 'milk.view'], ['leite/coleta', milk.collection, 'milk.view'], ['leite/historico', milk.history, 'milk.view'], ['leite/por-animal', milk.byAnimal, 'milk.view'], ['leite/painel', milk.panel, 'milk.view'],
  ['racao/ingredientes', feed.ingredients, 'feed.view'], ['racao/fabricacao', feed.fabrication, 'feed.view'], ['racao/lotes', feed.batches, 'feed.view'],
  ['racao/lote/:id', feed.batchPage, 'feed.view'], ['racao/distribuicao', feed.distribution, 'feed.view'], ['racao/estoque', feed.stock, 'feed.view'], ['racao/consumo', feed.consumption, 'feed.view'],
  ['maquinas/lista', machines.list, 'machines.view'], ['maquina/:id', machines.machinePage, 'machines.view'], ['maquinas/servicos', machines.services, 'machines.view'],
  ['maquinas/operadores', machines.operators, 'machines.view'], ['maquinas/horas', machines.hours, 'machines.view'], ['maquinas/combustivel', machines.fuel, 'machines.view'], ['maquinas/manutencao', machines.maintenance, 'machines.view'],
  ['estoque/produtos', inventory.products, 'inventory.view'], ['estoque/entradas', inventory.entries, 'inventory.view'], ['estoque/saidas', inventory.exits, 'inventory.view'],
  ['estoque/inventario', inventory.count, 'inventory.view'], ['estoque/minimo', inventory.minimum, 'inventory.view'], ['produto/:id', inventory.productPage, 'inventory.view'],
  ['funcionarios/cadastro', employees.list, 'employees.view'], ['funcionario/:id', employees.employeePage, 'employees.view'],
  ['funcionarios/salarios', employees.salaries, 'payroll.view'], ['funcionarios/vales', employees.advances, 'payroll.view'],
  ['funcionarios/descontos', employees.discounts, 'payroll.view'], ['funcionarios/pagamentos', employees.payments, 'payroll.view'],
  ['relatorios', reports.index, 'reports.view'], ['relatorios/:id', reports.view, 'reports.view'],
  ['alertas', alertsPage.render, 'alerts.view'],
  ['config', settings.render, ['settings.edit', 'users.manage', 'audit.view', 'backup.manage']], ['config/:tab', settings.render, ['settings.edit', 'users.manage', 'audit.view', 'backup.manage']],
];
function matchRoute(path) {
  for (const [pattern, fn, perm] of ROUTES) {
    const pp = pattern.split('/'), xp = path.split('/');
    if (pp.length !== xp.length) continue;
    const params = {};
    if (pp.every((p, i) => p.startsWith(':') ? (params[p.slice(1)] = decodeURIComponent(xp[i]), true) : p === xp[i])) return { fn, perm, params };
  }
  return null;
}
const parseHash = () => {
  const h = location.hash.replace(/^#\/?/, '') || '';
  const [path, qs] = h.split('?');
  return { path: path || '', query: Object.fromEntries(new URLSearchParams(qs || '')) };
};
const homeRoute = () => auth.can('dashboard.view') ? '#/dashboard' : '#/rapido';

// ---------- Layout ----------
function shell() {
  const u = auth.currentUser(); const f = farm();
  root.innerHTML = `<div class="app">
    <aside class="sidebar" id="sidebar">
      <div class="side-brand"><a href="${homeRoute()}"><img src="${esc(f.logo || 'assets/logo.png')}" alt="${esc(f.name)}"></a>${natal.natalAtivo() ? natal.luzes(12) : ''}</div>
      <nav class="side-nav" id="side-nav"></nav>
      <div class="side-foot">${esc(f.name)} · ${esc(f.city)}<br>Perfil: ${esc(auth.currentRole()?.name || '')}</div>
    </aside>
    <div class="backdrop" id="backdrop"></div>
    <div class="main">
      <header class="topbar">${natal.natalAtivo() ? natal.luzes(32) : ''}
        <button class="icon-btn menu-btn" id="menu-btn" aria-label="Menu">${icon('menu', 22)}</button>
        <div class="search">${icon('search', 18)}<input id="gsearch" type="search" placeholder="Pesquisar animal, ID, brinco, funcionário, produto, máquina, lote…" autocomplete="off"><div class="search-results" id="gresults" hidden></div></div>
        <div class="top-right">
          <span id="net" class="net"></span>
          <button class="icon-btn reload-btn" id="reload-btn" aria-label="Recarregar" title="Recarregar: envia e busca os lançamentos e abre a versão mais nova do sistema">${icon('refresh', 20)}</button>
          <a class="icon-btn" href="#/alertas" aria-label="Alertas" style="position:relative" ${auth.can('alerts.view') ? '' : 'hidden'}>${icon('bell', 20)}<span id="bell-count" class="nav-count" style="position:absolute;top:0;right:-2px" hidden></span></a>
          <button class="user-chip" id="user-chip"><span class="avatar">${esc((u.name || '?').split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase())}</span><span class="uname small"><b>${esc(u.name)}</b></span></button>
        </div>
      </header>
      <main class="content" id="page"></main>
    </div>
  </div>`;
  drawNav();
  $('#menu-btn').onclick = () => toggleSide(true);
  $('#backdrop').onclick = () => toggleSide(false);
  $('#user-chip').onclick = userMenu;
  $('#reload-btn').onclick = recarregar;
  bindSearch();
  updateNet();
}
const toggleSide = (open) => { $('#sidebar').classList.toggle('open', open); $('#backdrop').classList.toggle('show', open); };

function drawNav() {
  const cur = location.hash.split('?')[0];
  const nav = $('#side-nav'); if (!nav) return;
  const alertCount = auth.can('alerts.view') ? openAlerts(computeAlerts().filter(a => !a.perm || auth.can(a.perm))).filter(a => a.state === 'novo').length : 0;
  nav.innerHTML = MENU.filter(m => allowed(m.perm)).map(m => {
    if (!m.items) {
      const on = cur === m.href || (m.href !== '#/dashboard' && cur.startsWith(m.href + '/'));
      return `<a class="nav-item ${on ? 'on' : ''}" href="${m.href}">${icon(m.icon)}<span>${esc(m.label)}</span>${m.badge && alertCount ? `<span class="nav-count">${alertCount}</span>` : ''}</a>`;
    }
    const items = m.items.filter(i => allowed(i[2]));
    const open = items.some(i => cur.startsWith(i[0])) || cur.startsWith(`#/${m.key}`) || (m.key === 'rebanho' && cur.startsWith('#/animal/')) || (m.key === 'maquinas' && cur.startsWith('#/maquina/')) || (m.key === 'estoque' && cur.startsWith('#/produto/')) || (m.key === 'funcionarios' && cur.startsWith('#/funcionario/'));
    return `<details class="nav-group" ${open ? 'open' : ''}><summary>${icon(m.icon)}<span>${esc(m.label)}</span>${icon('down', 16, 'chev')}</summary>
      <div class="nav-sub">${items.map(i => `<a href="${i[0]}" class="${cur.startsWith(i[0]) ? 'on' : ''}">${esc(i[1])}</a>`).join('')}</div></details>`;
  }).join('');
  const bell = $('#bell-count'); if (bell) { bell.hidden = !alertCount; bell.textContent = alertCount; }
  $$('a', nav).forEach(a => a.addEventListener('click', () => toggleSide(false)));
}

function userMenu(e) {
  e.stopPropagation();
  const old = $('.user-menu'); if (old) { old.remove(); return; }
  const m = document.createElement('div'); m.className = 'user-menu';
  const u = auth.currentUser();
  m.innerHTML = `<div style="padding:8px 12px"><b>${esc(u.name)}</b><div class="muted small">${esc(u.username)} · ${esc(auth.currentRole()?.name || '')}</div></div>
    <button data-a="pw">${icon('shield', 18)} Alterar minha senha</button>
    <button data-a="rc">${icon('refresh', 18)} Gerar código de recuperação</button>
    ${auth.can('backup.manage') ? `<a href="#/config/backup">${icon('database', 18)} Backup</a>` : ''}
    <button data-a="out">${icon('logout', 18)} Sair</button>`;
  document.body.appendChild(m);
  const close = () => { m.remove(); document.removeEventListener('click', close); };
  setTimeout(() => document.addEventListener('click', close), 0);
  m.querySelector('[data-a=out]').onclick = () => { auth.logout(); history.replaceState(null, '', location.pathname); boot(); };
  m.querySelector('[data-a=pw]').onclick = () => settings.changeOwnPassword();
  m.querySelector('[data-a=rc]').onclick = () => newOwnRecoveryCode();
}

// ---------- Pesquisa global ----------
function searchAll(q) {
  const n = normalize(q); if (n.length < 1) return [];
  const has = (...xs) => xs.some(x => normalize(x).includes(n));
  const out = [];
  if (auth.can('herd.view')) db.all('animals').filter(a => has(a.name, a.tag, pad(a.code), String(a.code), a.breed)).slice(0, 8)
    .forEach(a => out.push({ g: 'Animais', icon: 'cow', label: animalLabel(a), sub: [a.tag && `Brinco ${a.tag}`, a.breed, a.status].filter(Boolean).join(' · '), href: `#/animal/${a.id}`, rank: normalize(a.name) === n || a.tag === q || String(a.code) === q.replace(/^0+/, '') ? 0 : 1 }));
  if (auth.can('employees.view')) db.all('employees').filter(e => has(e.name, e.cpf, e.position, e.phone)).slice(0, 5)
    .forEach(e => out.push({ g: 'Funcionários', icon: 'user', label: e.name, sub: `${e.position || ''} · ${e.status}`, href: `#/funcionario/${e.id}` }));
  if (auth.can('inventory.view')) db.all('inventory').filter(p => has(p.name, p.code, p.category, p.supplier)).slice(0, 5)
    .forEach(p => out.push({ g: 'Produtos', icon: 'package', label: p.name, sub: `${p.code || ''} · ${p.category} · saldo ${p.quantity} ${p.unit}`, href: `#/produto/${p.id}` }));
  if (auth.can('machines.view')) db.all('machines').filter(m => has(m.name, m.identification, m.brand, m.model)).slice(0, 5)
    .forEach(m => out.push({ g: 'Máquinas', icon: 'tractor', label: m.name, sub: [m.type, m.brand, m.model, m.status].filter(Boolean).join(' · '), href: `#/maquina/${m.id}` }));
  if (auth.can('feed.view')) db.all('feed_batches').filter(b => has(b.lot_number, '#' + b.lot_number, 'lote ' + b.lot_number)).slice(0, 5)
    .forEach(b => out.push({ g: 'Lotes de ração', icon: 'layers', label: `Lote #${b.lot_number}`, sub: `${b.feed_type} · ${fmtDate(b.date)}`, href: `#/racao/lote/${b.id}` }));
  return out.sort((a, b) => (a.rank ?? 1) - (b.rank ?? 1));
}
function bindSearch() {
  const input = $('#gsearch'), box = $('#gresults');
  let items = [], hi = 0;
  const draw = () => {
    items = searchAll(input.value);
    if (!input.value.trim()) { box.hidden = true; return; }
    let g = '';
    box.innerHTML = items.length ? items.map((it, i) => `${it.g !== g ? `<div class="sr-group">${esc(g = it.g)}</div>` : ''}<a class="sr-item ${i === hi ? 'hi' : ''}" href="${it.href}" data-i="${i}">${icon(it.icon, 18)}<div><div><b>${esc(it.label)}</b></div><div class="muted small">${esc(it.sub)}</div></div></a>`).join('')
      : `<div class="combo-empty">Nada encontrado para "${esc(input.value)}".</div>`;
    box.hidden = false;
  };
  input.addEventListener('input', debounce(() => { hi = 0; draw(); }, 120));
  input.addEventListener('focus', draw);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { hi = Math.min(items.length - 1, hi + 1); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { hi = Math.max(0, hi - 1); draw(); e.preventDefault(); }
    if (e.key === 'Enter' && items[hi]) { location.hash = items[hi].href; box.hidden = true; input.blur(); }
    if (e.key === 'Escape') { box.hidden = true; input.blur(); }
  });
  box.addEventListener('click', (e) => { if (e.target.closest('.sr-item')) { box.hidden = true; input.value = ''; } });
  document.addEventListener('click', (e) => { if (!e.target.closest('.search')) box.hidden = true; });
}

// ---------- Botão de recarregar (no app da tela inicial do celular não há o botão do navegador) ----------
const comPrazo = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r('prazo'), ms))]);
let recarregando = false;
async function recarregar() {
  if (recarregando) return;
  if (document.querySelector('.modal-wrap, [data-hold].dirty')) { toast('Salve ou feche o formulário aberto antes de recarregar.', 'warn'); return; }
  recarregando = true; let aviso = false;
  const btn = $('#reload-btn'); if (btn) { btn.classList.add('girando'); btn.disabled = true; }
  try {
    await db.flush(); // tudo o que foi lançado fica gravado neste aparelho antes de recarregar
    if (navigator.onLine && sync.enabled()) {
      await comPrazo(sync.syncNow(true), 20000); // envia o que está guardado e baixa o que é novo
      let falta = 0; try { falta = await db.outboxCount(); } catch { }
      if (falta) aviso = true, toast(`${falta} lançamento${falta > 1 ? 's' : ''} ainda não ${falta > 1 ? 'foram enviados' : 'foi enviado'} ao servidor. ${falta > 1 ? 'Ficam' : 'Fica'} guardado${falta > 1 ? 's' : ''} neste aparelho e ${falta > 1 ? 'sobem' : 'sobe'} sozinho${falta > 1 ? 's' : ''} depois.`, 'warn', 4500);
    } else if (!navigator.onLine) {
      aviso = true; toast('Sem internet: o sistema recarrega com o que está neste aparelho. Os lançamentos ficam guardados e sobem quando a internet voltar.', 'warn', 4500);
    }
    if (navigator.onLine) await comPrazo(baixarVersaoNova(), 15000);
  } catch (e) { console.warn('recarregar', e); }
  await new Promise(r => setTimeout(r, aviso ? 2800 : 200)); // dá tempo de ler o aviso, se houver
  swRecarregou = true;
  location.reload();
}
// troca os arquivos guardados no aparelho pelos do servidor, para o recarregar abrir a versão mais nova
async function baixarVersaoNova() {
  if (!('serviceWorker' in navigator) || !window.caches) return;
  const reg = await navigator.serviceWorker.getRegistration();
  if (reg) {
    try { await reg.update(); } catch { }
    const novo = reg.installing || reg.waiting;
    if (novo && novo.state !== 'activated') await new Promise(r => { novo.addEventListener('statechange', () => { if (novo.state === 'activated' || novo.state === 'redundant') r(); }); setTimeout(r, 10000); });
  }
  const nomes = (await caches.keys()).filter(k => k.startsWith('fmr-app'));
  await Promise.all(nomes.map(async (nome) => {
    const cache = await caches.open(nome);
    const reqs = await cache.keys();
    await Promise.all(reqs.map(async (req) => {
      try { const res = await fetch(req.url, { cache: 'reload' }); if (res.ok) await cache.put(req, res); } catch { }
    }));
  }));
}

// ---------- Status de conexão ----------
let pendingCount = 0;
export async function updateNet() {
  const el = $('#net'); if (!el) return;
  // como num site: só aparece quando está sem internet (os lançamentos ficam guardados e sobem sozinhos)
  if (navigator.onLine) { el.style.display = 'none'; el.innerHTML = ''; return; }
  try { pendingCount = await db.outboxCount(); } catch { }
  el.style.display = ''; el.className = 'net net-off';
  el.innerHTML = `${icon('wifiOff', 16)}<span class="txt">SEM INTERNET</span>`;
  el.title = `Sem internet. O que for lançado fica guardado neste aparelho e é enviado sozinho quando a internet voltar${pendingCount ? ` (${pendingCount} guardado${pendingCount > 1 ? 's' : ''})` : ''}.`;
}
window.addEventListener('online', () => { updateNet(); sync.syncNow(); });
window.addEventListener('offline', updateNet);

// ---------- Renderização da página ----------
let lastPath = null;
export function render() {
  if (!auth.currentUser()) return;
  const { path, query } = parseHash();
  if (path.startsWith('convite')) { location.replace(homeRoute()); return; } // convite aberto com alguém já logado
  if (!path) { location.replace(homeRoute()); return; }
  const r = matchRoute(path);
  const page = $('#page'); if (!page) return;
  const samePage = lastPath === path;
  const y = window.scrollY;
  if (!r) { page.innerHTML = `<div class="empty-state"><h2>Página não encontrada</h2><p><a href="${homeRoute()}">Voltar ao início</a></p></div>`; return; }
  if (r.perm && !allowed(r.perm)) { page.innerHTML = `<div class="card empty-state">${icon('shield', 36)}<h2>Acesso restrito</h2><p>Seu perfil (${esc(auth.currentRole()?.name)}) não tem permissão para esta área.</p><a class="btn btn-primary" href="${homeRoute()}">Voltar</a></div>`; drawNav(); return; }
  try {
    page.innerHTML = recoveryBanner() + demoBanner() + (`#/${path}` === homeRoute() ? natal.faixaInicio((auth.currentUser().name || '').trim().split(/\s+/)[0]) : '');
    const holder = document.createElement('div'); page.appendChild(holder);
    r.fn(holder, { params: r.params, query });
    bindDemoBanner();
  } catch (e) { console.error(e); page.innerHTML = `<div class="card"><h2>Erro ao abrir a página</h2><p class="muted">${esc(e.message)}</p></div>`; }
  drawNav();
  if (samePage) window.scrollTo(0, y); else window.scrollTo(0, 0);
  lastPath = path;
  auth.touch();
}
const isDemo = () => db.all('animals').some(a => a.is_demo) || db.all('employees').some(e => e.is_demo);
async function newOwnRecoveryCode() {
  const u = auth.currentUser();
  if (u.recovery_hash && !await confirmDialog('Gerar um novo código de recuperação? O código anterior deixa de funcionar.', { ok: 'Gerar novo código' })) return;
  const code = await auth.setRecoveryCode(u.id);
  showRecoveryCodeModal(code, u.username);
}
function recoveryBanner() {
  const u = auth.currentUser();
  if (u.recovery_hash || !auth.can('users.manage')) return '';
  return `<div class="demo-banner no-print" style="background:var(--rose-100);border-color:var(--rose-200);color:var(--rose-700)">${icon('shield', 18)}<span><b>Você ainda não tem código de recuperação.</b> Sem ele, se esquecer a senha não será possível entrar.</span><button class="btn btn-sm btn-ghost" id="mk-rc">Gerar agora</button></div>`;
}
function demoBanner() {
  if (!isDemo()) return '';
  return `<div class="demo-banner no-print">${icon('alert', 18)}<span><b>DADOS DE DEMONSTRAÇÃO</b> — os registros atuais são fictícios, apenas para conhecer o sistema.</span>${auth.can('settings.edit') ? '<button class="btn btn-sm btn-ghost" id="rm-demo">Remover dados de demonstração</button>' : ''}</div>`;
}
function bindDemoBanner() {
  const rc = $('#mk-rc'); if (rc) rc.onclick = () => newOwnRecoveryCode();
  const b = $('#rm-demo'); if (!b) return;
  b.onclick = async () => {
    if (!await confirmDialog('Remover <b>todos</b> os dados de demonstração? Os registros que você lançou continuam.', { ok: 'Remover', danger: true })) return;
    const { removeDemo } = await import('./seed.js'); await removeDemo(); toast('Dados de demonstração removidos.'); render();
  };
}

window.addEventListener('hashchange', () => { $('.user-menu')?.remove(); render(); });
// Re-renderiza a página quando os dados mudam, exceto se houver edição em linha não salva (data-hold.dirty)
const rerender = debounce(() => { if (!document.querySelector('#page [data-hold].dirty')) render(); updateNet(); }, 120);

// ---------- Login e primeira configuração ----------
// remote: aparelho sem dados — o login é conferido no servidor da fazenda e os dados são baixados
function loginScreen(msg = '', username = '', { remote = false } = {}) {
  const f = farm();
  root.innerHTML = `<div class="login-page"><div class="login-card">
    <div class="brand"><img src="${esc(f.logo || 'assets/logo.png')}" alt="${esc(f.name)}"></div>${natal.loginFaixa()}
    <form id="login-form" autocomplete="on">
      <div><h2>Entrar no sistema</h2><div class="muted small">${esc(f.name)} · Gestão integrada</div>
        ${remote ? `<div class="form-intro" style="margin:10px 0 0">${icon('download', 16)} Primeiro acesso neste aparelho: entre com o seu usuário e senha. Os dados da fazenda são baixados automaticamente (precisa de internet só agora).</div>` : ''}</div>
      <label class="field"><span class="lbl">Usuário</span><input class="input" name="u" autocomplete="username" autocapitalize="none" required></label>
      <label class="field"><span class="lbl">Senha</span><input class="input" name="p" type="password" autocomplete="current-password" required></label>
      <div class="form-error" id="login-err" ${msg ? '' : 'hidden'}>${esc(msg)}</div>
      <button class="btn btn-primary btn-lg">Entrar</button>
      <button type="button" class="link-btn" id="forgot">Esqueci minha senha</button>
      <div class="muted small" style="text-align:center">${remote ? '' : navigator.onLine ? '' : 'Sem internet: o login funciona offline neste aparelho.'}</div>
    </form></div></div>`;
  natal.neve();
  const form = $('#login-form');
  $('#forgot').onclick = () => remote ? toast('Peça ao administrador para usar "Copiar acesso" ou "Redefinir senha" em Configurações › Usuários.', 'warn', 7000) : forgotScreen(form.u.value);
  if (username) { form.u.value = username; form.p.focus(); } else form.u.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('button', form); btn.disabled = true; btn.textContent = remote ? 'Baixando os dados da fazenda…' : 'Verificando…';
    const uname = form.u.value.trim(), pw = form.p.value;
    try {
      if (remote) {
        try { await sync.remoteLogin(uname, pw); }
        catch (e) { throw /incorretos/.test(e.message) ? new Error(`${e.message} Confira se digitou igual à mensagem de acesso (maiúsculas contam). Se o acesso acabou de ser enviado, peça ao administrador para abrir o sistema dele com internet e enviar de novo.`) : e; }
        await sync.syncNow(true);
        if (sync.state().error) throw new Error(sync.state().error);
        await db.flush();
        if (!db.all('users').length) throw new Error('Não foi possível baixar os dados da fazenda. Tente de novo.');
      }
      let u;
      try { u = await auth.login(uname, pw); }
      catch (e) {
        // a senha pode ter sido trocada em outro aparelho: confere no servidor e baixa a versão nova
        if (remote || !server() || !navigator.onLine || /Muitas tentativas/.test(e.message)) throw e;
        try { await sync.remoteLogin(uname, pw); sync.init(); await sync.syncNow(true); await db.flush(); } catch { throw e; }
        u = await auth.login(uname, pw);
      }
      // como um site: com internet, o servidor da fazenda confere o usuário e a senha
      if (!remote && server() && navigator.onLine) {
        const s = await Promise.race([sync.autoConnect(u, pw), new Promise(r => setTimeout(() => r('lento'), 12000))]);
        if (s === 'denied') { auth.logout(); throw new Error('Usuário ou senha incorretos.'); }
      }
      if (u.must_change_password) return mustChangeScreen(u);
      history.replaceState(null, '', homeRoute()); start();
    }
    catch (err) { $('#login-err').hidden = false; $('#login-err').textContent = err.message; btn.disabled = false; btn.textContent = 'Entrar'; }
  };
}

function setupScreen() {
  root.innerHTML = `<div class="login-page"><div class="login-card setup">
    <div class="brand"><img src="assets/logo.png" alt="Fazenda Mar de Rosas"></div>
    <form id="setup-form">
      <div><h2>Primeira configuração</h2><div class="muted small">Crie o usuário administrador. Ele terá acesso completo e poderá cadastrar os demais usuários.</div></div>
      <label class="field"><span class="lbl">Nome da fazenda</span><input class="input" name="farm" value="Fazenda Mar de Rosas" required></label>
      <label class="field"><span class="lbl">Seu nome</span><input class="input" name="name" required placeholder="Ex.: José Santiago"></label>
      <label class="field"><span class="lbl">Usuário (login)</span><input class="input" name="u" required autocapitalize="none" placeholder="Ex.: jose"></label>
      <label class="field"><span class="lbl">Senha</span><input class="input" name="p" type="password" required autocomplete="new-password"><span class="hint">Mínimo 6 caracteres, com letras e números.</span></label>
      <label class="field"><span class="lbl">Repita a senha</span><input class="input" name="p2" type="password" required autocomplete="new-password"></label>
      <label class="field check"><input type="checkbox" name="demo" checked> <span>Carregar dados de demonstração (fictícios, podem ser removidos depois)</span></label>
      <div class="form-error" id="setup-err" hidden></div>
      <button class="btn btn-primary btn-lg">Criar e entrar</button>
      <button type="button" class="btn btn-ghost" id="setup-backup">${icon('upload', 18)} Recebi um arquivo de backup</button><input type="file" id="setup-file" accept=".json,application/json" hidden>
      ${server() ? `<button type="button" class="btn btn-ghost" id="setup-sync">${icon('user', 18)} Já tenho usuário: entrar</button>` : ''}
    </form></div></div>`;
  const form = $('#setup-form');
  if ($('#setup-sync')) $('#setup-sync').onclick = () => loginScreen('', '', { remote: true });
  // Começar a partir de um backup (ex.: o consultor prepara o sistema e envia o arquivo ao dono)
  $('#setup-backup').onclick = () => $('#setup-file').click();
  $('#setup-file').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const err = (m) => { $('#setup-err').hidden = false; $('#setup-err').textContent = m; };
    let dump;
    try { dump = JSON.parse(await file.text()); } catch { return err('Este arquivo não é um backup do sistema da fazenda.'); }
    const users = (dump?.data?.users || []).filter(u => u.active && !u.deleted_at);
    if (dump?.app !== 'fazenda-mar-de-rosas' || !users.length) return err('Este arquivo não é um backup válido do sistema da fazenda (ou não tem usuários ativos).');
    const animals = (dump.data.animals || []).filter(a => !a.deleted_at).length;
    if (!await confirmDialog(`Carregar o backup <b>${esc(file.name)}</b>?<br>${users.length} usuário(s) e ${animals} animal(is). Depois, entre com o usuário e a senha que você recebeu.`, { title: 'Começar com o backup', ok: 'Carregar' })) { e.target.value = ''; return; }
    try {
      await db.importData(dump);
      ensureDefaults();
      for (const r of auth.DEFAULT_ROLES) if (!db.get('roles', r.id)) db.putRaw('roles', { ...r, created_at: db.DEFAULT_TS, updated_at: db.DEFAULT_TS }, { sync: true });
      await db.flush();
      loginScreen();
      toast('Dados carregados. Entre com o usuário e a senha que você recebeu.', 'ok', 6000);
    } catch (e2) { err(e2.message); }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const err = (m) => { $('#setup-err').hidden = false; $('#setup-err').textContent = m; };
    const prob = auth.passwordProblem(form.p.value);
    if (prob) return err(prob);
    if (form.p.value !== form.p2.value) return err('As senhas não conferem.');
    if (!/^[a-z0-9._-]{3,}$/i.test(form.u.value.trim())) return err('Usuário: use pelo menos 3 letras/números, sem espaços.');
    const btn = $('button', form); btn.disabled = true; btn.textContent = 'Criando…';
    db.setSetting('farm', { ...farm(), name: form.farm.value.trim() });
    const u = await auth.createUser({ name: form.name.value.trim(), username: form.u.value.trim(), password: form.p.value, role_id: 'role-admin' });
    await auth.login(u.username, form.p.value);
    const code = await auth.setRecoveryCode(u.id, { description: `Código de recuperação criado para o administrador ${u.username}` });
    if (form.demo.checked) {
      try { const { loadDemo } = await import('./seed.js'); await loadDemo(); }
      catch (e2) { console.error(e2); toast('Não foi possível carregar todos os dados de demonstração: ' + e2.message, 'err', 6000); }
    }
    codeScreen(code, u.username, 'Administrador criado! Guarde o código de recuperação', start);
  };
}

// Primeiro acesso de quem recebeu uma senha provisória: cria a própria senha e recebe um código novo
function mustChangeScreen(u) {
  root.innerHTML = `<div class="login-page"><div class="login-card"><div class="brand"><img src="${esc(farm().logo || 'assets/logo.png')}" alt=""></div>
    <form id="must-form"><div><h2>Bem-vindo, ${esc(u.name.split(' ')[0])}!</h2><div class="muted small">Você entrou com uma senha provisória. Crie agora a sua senha pessoal: só você vai saber.</div></div>
      <label class="field"><span class="lbl">Nova senha</span><input class="input" name="p" type="password" required autocomplete="new-password"><span class="hint">Mínimo 6 caracteres, com letras e números.</span></label>
      <label class="field"><span class="lbl">Repita a nova senha</span><input class="input" name="p2" type="password" required autocomplete="new-password"></label>
      <div class="form-error" id="must-err" hidden></div>
      <button class="btn btn-primary btn-lg">Salvar minha senha</button>
      <button type="button" class="link-btn" id="must-out">Sair</button></form></div></div>`;
  const form = $('#must-form');
  form.p.focus();
  $('#must-out').onclick = () => { auth.logout(); loginScreen(); };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const err = (m) => { $('#must-err').hidden = false; $('#must-err').textContent = m; };
    const prob = auth.passwordProblem(form.p.value);
    if (prob) return err(prob);
    if (form.p.value !== form.p2.value) return err('As senhas não conferem.');
    if ((await auth.hashPassword(form.p.value, u.password_salt)).hash === u.password_hash) return err('Escolha uma senha diferente da provisória.');
    const btn = $('button.btn-primary', form); btn.disabled = true; btn.textContent = 'Salvando…';
    await auth.setPassword(u.id, form.p.value);
    const code = await auth.setRecoveryCode(u.id, { description: `${u.name} criou a própria senha e recebeu um novo código de recuperação` });
    auth.refresh();
    codeScreen(code, u.username, 'Senha criada! Guarde o seu código de recuperação', () => { history.replaceState(null, '', homeRoute()); start(); });
  };
}

// Tela cheia com o código de recuperação; só continua depois de confirmar que guardou
function codeScreen(code, username, title, next) {
  root.innerHTML = `<div class="login-page"><div class="login-card"><div class="brand"><img src="${esc(farm().logo || 'assets/logo.png')}" alt=""></div>
    <form id="code-form"><div><h2>${esc(title)}</h2><div class="muted small">Usuário: <b>${esc(username)}</b></div></div>
    ${recoveryCodeHTML(code, username)}<button class="btn btn-primary btn-lg" disabled>Continuar</button></form></div></div>`;
  const form = $('#code-form'), btn = $('button.btn-primary', form);
  bindRecoveryCode(form, code, username, (ok) => { btn.disabled = !ok; });
  form.onsubmit = (e) => { e.preventDefault(); next(); };
}

// Esqueci minha senha: usuário + código de recuperação → nova senha
function forgotScreen(username = '') {
  const legacy = !auth.adminHasRecovery();
  root.innerHTML = `<div class="login-page"><div class="login-card"><div class="brand"><img src="${esc(farm().logo || 'assets/logo.png')}" alt=""></div>
    <form id="forgot-form"><div><h2>Redefinir senha</h2><div class="muted small">Use o código de recuperação que apareceu quando o usuário foi criado. Se você não é administrador, peça ao administrador para trocar sua senha em Configurações › Usuários.</div></div>
      <label class="field"><span class="lbl">Usuário</span><input class="input" name="u" required autocapitalize="none" value="${esc(username)}"></label>
      <label class="field"><span class="lbl">Código de recuperação</span><input class="input" name="c" required autocapitalize="characters" autocomplete="off" placeholder="XXXX-XXXX-XXXX"></label>
      <label class="field"><span class="lbl">Nova senha</span><input class="input" name="p" type="password" required autocomplete="new-password"><span class="hint">Mínimo 6 caracteres, com letras e números.</span></label>
      <label class="field"><span class="lbl">Repita a nova senha</span><input class="input" name="p2" type="password" required autocomplete="new-password"></label>
      <div class="form-error" id="forgot-err" hidden></div>
      <button class="btn btn-primary btn-lg">Redefinir senha</button>
      <button type="button" class="btn btn-ghost" id="forgot-back">Voltar ao login</button>
      ${legacy ? '' : `<button type="button" class="link-btn" id="forgot-lost">Perdi a senha e também o código</button>`}
      <div class="reset-box" id="reset-box" ${legacy ? '' : 'hidden'}><b>${legacy ? 'Não tem código?' : 'Sem senha e sem código'}</b><p class="muted small" style="margin:6px 0 10px">${legacy ? 'Este aparelho foi configurado antes do código de recuperação existir. ' : ''}Sem a senha e sem o código, a única saída é <b>recomeçar o sistema neste aparelho</b>: um arquivo de backup com os dados atuais é baixado antes, e tudo volta para a primeira configuração, onde você cria um novo acesso. Antes, procure na pasta Downloads o arquivo <b>codigo-recuperacao-…txt</b>.</p>
        <button type="button" class="btn btn-danger" id="forgot-reset">Recomeçar este aparelho</button></div>
    </form></div></div>`;
  const form = $('#forgot-form');
  const lost = $('#forgot-lost');
  if (lost) lost.onclick = () => { $('#reset-box').hidden = false; lost.hidden = true; $('#reset-box').scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  (username ? form.c : form.u).focus();
  $('#forgot-back').onclick = () => loginScreen();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const err = (m) => { $('#forgot-err').hidden = false; $('#forgot-err').textContent = m; };
    if (form.p.value !== form.p2.value) return err('As senhas não conferem.');
    const btn = $('button.btn-primary', form); btn.disabled = true; btn.textContent = 'Verificando…';
    try {
      const uname = form.u.value.trim(), pw = form.p.value;
      const code = await auth.recoverPassword(uname, form.c.value, pw);
      await auth.login(uname, pw);
      codeScreen(code, uname, 'Senha redefinida! Guarde o seu NOVO código', () => { history.replaceState(null, '', homeRoute()); start(); });
    } catch (e2) { err(e2.message); btn.disabled = false; btn.textContent = 'Redefinir senha'; }
  };
  const reset = $('#forgot-reset');
  if (reset) reset.onclick = async () => {
    const r = await confirmDialog('Todos os dados do sistema da fazenda <b>neste aparelho</b> serão apagados (um backup será baixado antes). Para confirmar, digite <b>APAGAR</b>.', { title: 'Recomeçar este aparelho', ok: 'Apagar e recomeçar', danger: true, input: 'Digite APAGAR' });
    if (!r) return;
    if (r.value.trim().toUpperCase() !== 'APAGAR') { toast('Nada foi apagado: a palavra digitada não confere.', 'warn'); return; }
    const { downloadJSON } = await import('./export.js');
    await db.flush();
    downloadJSON(db.exportData(), `backup-antes-de-recomecar-${new Date().toISOString().slice(0, 10)}.json`);
    await new Promise(res => setTimeout(res, 800)); // dá tempo de o download começar
    await db.wipeAll();
    Object.keys(localStorage).filter(k => k.startsWith('fmr_')).forEach(k => localStorage.removeItem(k));
    location.replace(location.pathname);
  };
}

// ---------- Boot ----------
function start() {
  natal.tirarNeve();
  shell();
  if (!location.hash || location.hash === '#/' || location.hash === '#' || location.hash.startsWith('#/instalar-novo')) location.replace(homeRoute());
  render();
  sync.init(() => { updateNet(); });
  // o servidor deixou de aceitar este usuário/senha (ex.: senha trocada em outro aparelho): pede o login de novo
  sync.onLinkChange((s) => {
    if (s === 'denied' && auth.currentUser() && $('#side-nav')) { const un = auth.currentUser().username; auth.logout(); loginScreen('Entre de novo com o seu usuário e senha.', un); }
  });
  sync.autoConnect(auth.currentUser());
  autoBackup();
  natal.mensagemAoEntrar(auth.currentUser(), farm().name);
}
async function autoBackup() {
  if (!db.setting('backup_auto', true) || !auth.can('backup.manage') && !auth.can('dashboard.view')) return;
  const last = db.setting('last_backup');
  if (!last || Date.now() - new Date(last.at).getTime() > 24 * 3600e3) {
    try { await db.saveSnapshot('auto'); } catch (e) { console.warn('backup automático falhou', e); }
  }
}

let started = false;
export async function boot() {
  natal.aplicarTema();
  if (!window.isSecureContext || !crypto.subtle) {
    root.innerHTML = `<div class="login-page"><div class="login-card"><form><h2>Acesso seguro necessário</h2><p>Abra o sistema por um endereço <b>https://</b> (ou localhost). Isso protege as senhas e permite funcionar offline.</p></form></div></div>`;
    return;
  }
  if (!started) {
    await db.open();
    ensureDefaults();
    for (const r of auth.DEFAULT_ROLES) if (!db.get('roles', r.id)) db.putRaw('roles', { ...r, created_at: db.DEFAULT_TS, updated_at: db.DEFAULT_TS }, { sync: true });
    db.onChange(() => { if (auth.currentUser()) { auth.refresh(); rerender(); } });
    started = true;
  }
  const invite = readInvite();
  // aparelho sem dados: login no servidor da fazenda (#/instalar-novo: sistema novo e vazio, só para quem instala)
  if (!db.all('users').length) return server() && !location.hash.startsWith('#/instalar-novo') ? loginScreen('', invite?.u || '', { remote: true }) : setupScreen();
  if (auth.restoreSession()) return auth.currentUser().must_change_password ? mustChangeScreen(auth.currentUser()) : start();
  loginScreen('', invite?.u || '');
}

let swRecarregou = false;
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  // quando uma versão nova do app é instalada, recarrega uma vez para usá-la (só se já havia versão anterior)
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || swRecarregou || recarregando || document.querySelector('.modal-wrap, [data-hold].dirty')) return;
    swRecarregou = true; location.reload();
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW', e)));
}
if (navigator.storage?.persist) navigator.storage.persist().catch(() => { });
window.addEventListener('error', (e) => console.error(e.error || e.message));
boot().catch(e => { console.error(e); root.innerHTML = `<div class="login-page"><div class="login-card"><form><h2>Erro ao iniciar</h2><p>${esc(e.message)}</p></form></div></div>`; });
