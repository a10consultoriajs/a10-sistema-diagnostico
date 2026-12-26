// LANÇAMENTO RÁPIDO — telas grandes e diretas para o campo.
import * as db from '../db.js';
import * as F from '../forms.js';
import * as S from '../services.js';
import { can, currentUser } from '../auth.js';
import { icon, $, $$, toast, pageHead, mountCombo } from '../ui.js';
import { esc, today, fmtNum, num, fmtDate, addDays } from '../util.js';
import { shiftLabel } from '../config.js';
import { pageState } from './common.js';

export const QUICK_ACTIONS = [
  { k: 'animal', label: 'Novo animal', icon: 'cow', perm: 'herd.edit', fn: () => F.animalForm() },
  { k: 'birth', label: 'Nascimento', icon: 'star', perm: 'births.edit', fn: () => F.birthForm() },
  { k: 'milk', label: 'Lançamento do leite', icon: 'milk', perm: 'milk.edit', fn: () => { location.hash = '#/leite/lancar'; } },
  { k: 'death', label: 'Mortalidade', icon: 'trendDown', perm: 'deaths.edit', fn: () => F.deathForm(), rose: true },
  { k: 'discard', label: 'Descarte', icon: 'arrowOut', perm: 'herd.edit', fn: () => F.discardForm(), rose: true },
  { k: 'dist', label: 'Distribuição de ração', icon: 'truck', perm: 'feed.edit', fn: () => F.distributionForm() },
  { k: 'fab', label: 'Fabricar ração', icon: 'factory', perm: 'feed.edit', fn: () => F.fabricationForm() },
  { k: 'in', label: 'Entrada estoque', icon: 'arrowIn', perm: 'inventory.edit', fn: () => F.stockInForm() },
  { k: 'out', label: 'Saída estoque', icon: 'arrowOut', perm: 'inventory.edit', fn: () => F.stockOutForm() },
  { k: 'service', label: 'Serviço de máquina', icon: 'tractor', perm: 'machines.edit', fn: () => F.serviceForm() },
  { k: 'employee', label: 'Novo funcionário', icon: 'user', perm: 'employees.edit', fn: () => F.employeeForm() },
  { k: 'advance', label: 'Vale', icon: 'money', perm: 'payroll.edit', fn: () => F.advanceForm() },
];

const TILES = [
  { k: 'milk', label: 'Lançamento do leite', sub: 'Período, horário e litros', icon: 'milk', perm: 'milk.edit', fn: () => { location.hash = '#/leite/lancar'; } },
  { k: 'coleta', label: 'Coleta de leite', sub: 'Litros que a coleta informou', icon: 'truck', perm: 'milk.edit', fn: () => F.collectionForm() },
  { k: 'birth', label: 'Nascimento', sub: 'Cria já entra no rebanho', icon: 'star', perm: 'births.edit' },
  { k: 'dist', label: 'Distribuir ração', sub: 'Lote → kg → nº de animais', icon: 'truck', perm: 'feed.edit' },
  { k: 'fab', label: 'Batida de ração', sub: 'Gera lote e baixa ingredientes', icon: 'factory', perm: 'feed.edit' },
  { k: 'service', label: 'Serviço de trator', sub: 'Início e fim — horas automáticas', icon: 'tractor', perm: 'machines.edit' },
  { k: 'in', label: 'Entrada no estoque', sub: 'Chegou mercadoria', icon: 'arrowIn', perm: 'inventory.edit' },
  { k: 'out', label: 'Saída do estoque', sub: 'Retirou do almoxarifado', icon: 'arrowOut', perm: 'inventory.edit' },
  { k: 'weight', label: 'Pesagem', sub: 'Animal → peso', icon: 'scale', perm: 'weights.edit', fn: () => F.weightForm() },
  { k: 'health', label: 'Vacina / tratamento', sub: 'Baixa o produto do estoque', icon: 'health', perm: 'health.edit', fn: () => F.healthForm() },
  { k: 'death', label: 'Mortalidade', sub: 'Registrar morte', icon: 'trendDown', perm: 'deaths.edit' },
  { k: 'discard', label: 'Descarte', sub: 'Animal vendido: dar baixa no rebanho', icon: 'arrowOut', perm: 'herd.edit' },
];

export function render(el, { query }) {
  if (query.modo === 'ordenha') { location.hash = '#/leite/registrar'; return; } // lista por vaca foi substituída pelo total do período
  const tiles = TILES.filter(t => can(t.perm));
  el.innerHTML = `${pageHead('Lançamento rápido', `Olá, ${esc(currentUser().name.split(' ')[0])}! Data, horário e usuário são registrados automaticamente.`)}
    ${tiles.length ? `<div class="qgrid">${tiles.map(t => `<button class="qtile" data-t="${t.k}"><span class="qi">${icon(t.icon, 26)}</span><b>${esc(t.label)}</b><span>${esc(t.sub)}</span></button>`).join('')}</div>` : '<div class="card empty-state">Seu perfil não possui lançamentos liberados. Fale com o administrador.</div>'}`;
  $$('[data-t]', el).forEach(b => b.onclick = () => {
    const t = TILES.find(x => x.k === b.dataset.t);
    (t.fn || QUICK_ACTIONS.find(a => a.k === t.k).fn)();
  });
}
