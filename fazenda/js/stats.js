// Indicadores calculados a partir dos dados reais (usados no painel, fichas e relatórios).
import * as db from './db.js';
import { inRange, daysOf, monthsOf, num, sum, round, groupBy, today, addDays, toISODate, parseDate, monthKey } from './util.js';
import { isActive, isPregnant, pregnancyKind, animalName } from './services.js';
import { COLLECTION } from './config.js';

// ---------- Rebanho ----------
export const entryDate = (a) => a.entry_date || a.birth_date || (a.created_at || '').slice(0, 10);
export function herdCounts() {
  const all = db.all('animals');
  const active = all.filter(isActive);
  return {
    total: all.length, active: active.length,
    producing: active.filter(a => a.status === 'Lactação').length, // vacas em lactação
    dry: active.filter(a => a.status === 'Vaca seca').length,
    pregnant: active.filter(isPregnant).length,
    pregnantCows: active.filter(a => pregnancyKind(a) === 'vaca').length,
    pregnantHeifers: active.filter(a => pregnancyKind(a) === 'novilha').length,
    discarded: all.filter(a => a.status === 'Descarte').length,
    females: active.filter(a => a.sex === 'F').length, males: active.filter(a => a.sex === 'M').length,
  };
}
export const herdAt = (date) => db.all('animals').filter(a => entryDate(a) <= date && (!a.exit_date || a.exit_date > date)).length;
export const birthsIn = (r) => db.where('animal_births', b => inRange(b.birth_date, r));
export const deathsIn = (r) => db.where('animal_deaths', d => inRange(d.date, r));

// ---------- Leite ----------
// Medição da fazenda: total de cada período (manhã, tarde, noite), sem animal.
// Registros antigos, feitos por vaca, continuam valendo nos totais.
// Medição da coleta: shift = 'coleta' (litros informados pelo pessoal da coleta). Nunca entra nos totais da fazenda.
export const isCollection = (m) => m.shift === COLLECTION;
export const milkIn = (r, animalId = null) => db.where('milk_production', m => !isCollection(m) && inRange(m.date, r) && (!animalId || m.animal_id === animalId));
export const milkTotal = (r, animalId) => round(sum(milkIn(r, animalId), m => m.liters), 2);
export function milkByDay(r, animalId) {
  const g = groupBy(milkIn(r, animalId), m => m.date);
  return daysOf(r).map(d => ({ date: d, liters: round(sum(g.get(d) || [], m => m.liters), 2) }));
}
export function milkByMonth(r, animalId) {
  const g = groupBy(milkIn(r, animalId), m => monthKey(m.date));
  return monthsOf(r).map(mk => ({ month: mk, liters: round(sum(g.get(mk) || [], m => m.liters), 2) }));
}
// Totais da fazenda por dia e período: { date, manha, tarde, noite, total }
export function milkDays(r) {
  const g = groupBy(milkIn(r), m => m.date);
  return [...g.entries()].map(([date, rows]) => {
    const p = (s) => round(sum(rows.filter(x => x.shift === s), x => x.liters), 2);
    return { date, manha: p('manha'), tarde: p('tarde'), noite: p('noite'), total: round(sum(rows, x => x.liters), 2), rows };
  }).sort((a, b) => b.date.localeCompare(a.date));
}
export const lactatingCount = () => db.count('animals', a => a.status === 'Lactação' && !a.deleted_at);
// Média por vaca/dia: total ÷ vacas ordenhadas em cada dia com produção.
// Dia lançado pelo total do período: conta as vacas em lactação de hoje (o sistema não guarda quantas eram naquele dia).
// Dia antigo, lançado por vaca: conta as vacas que tiveram lançamento.
export function milkAvgFromRows(rows) {
  const cows = lactatingCount();
  let liters = 0, cowDays = 0;
  for (const [, rs] of groupBy(rows, m => m.date)) {
    liters += sum(rs, m => m.liters);
    cowDays += rs.some(m => !m.animal_id) ? cows : new Set(rs.map(m => m.animal_id)).size;
  }
  return cowDays ? round(liters / cowDays, 2) : 0;
}
export const milkAvgPerAnimal = (r) => milkAvgFromRows(milkIn(r));
export const milkAnimalsCount = (r) => new Set(milkIn(r).filter(m => m.animal_id).map(m => m.animal_id)).size;

// Coleta × fazenda: cada coleta é comparada com o que a fazenda mediu desde a coleta anterior até o dia da coleta.
export const collectionsIn = (r) => db.where('milk_production', m => isCollection(m) && inRange(m.date, r));
export function collectionCheck(r) {
  const all = db.where('milk_production', isCollection).sort((a, b) => a.date.localeCompare(b.date) || String(a.created_at).localeCompare(String(b.created_at)));
  const out = [];
  all.forEach((c, i) => {
    if (!inRange(c.date, r)) return;
    const prev = all.slice(0, i).reverse().find(x => x.date < c.date);
    const from = prev ? addDays(prev.date, 1) : c.date;
    const sameDay = all.filter(x => x.date === c.date);
    const farm = sameDay[sameDay.length - 1] === c ? milkTotal({ from, to: c.date }) : null; // 2 coletas no mesmo dia: compara a soma na última
    const collected = sameDay[sameDay.length - 1] === c ? round(sum(sameDay, x => x.liters), 2) : null;
    out.push({ row: c, date: c.date, from, liters: num(c.liters), collected, farm, diff: farm == null ? null : round(collected - farm, 2), pct: farm ? round((collected - farm) / farm * 100, 1) : null });
  });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
// Linhas diárias de um animal: manhã, tarde, total
export function animalDaily(animalId, r) {
  const g = groupBy(milkIn(r, animalId), m => m.date);
  return [...g.entries()].map(([date, rows]) => {
    const manha = sum(rows.filter(x => x.shift === 'manha'), x => x.liters), tarde = sum(rows.filter(x => x.shift === 'tarde'), x => x.liters);
    return { date, manha: round(manha, 2), tarde: round(tarde, 2), total: round(manha + tarde, 2), rows };
  }).sort((a, b) => b.date.localeCompare(a.date));
}
// Total e média diária (sobre dias com ordenha) num período
export function periodStat(animalId, r) {
  const d = animalDaily(animalId, r);
  const total = round(sum(d, x => x.total), 2);
  return { total, days: d.length, avg: d.length ? round(total / d.length, 2) : 0 };
}
export function animalMilkSummary(animalId) {
  const t = today();
  const all = db.where('milk_production', m => m.animal_id === animalId);
  const first = all.map(m => m.date).sort()[0];
  return {
    today: milkTotal({ from: t, to: t }, animalId),
    avg30: periodStat(animalId, { from: addDays(t, -29), to: t }).avg,
    total: round(sum(all, m => m.liters), 2),
    first, last: all.map(m => m.date).sort().pop(),
  };
}
// Ranking por animal no período
export function milkByAnimal(r) {
  const g = groupBy(milkIn(r).filter(m => m.animal_id), m => m.animal_id);
  return [...g.entries()].map(([id, rows]) => {
    const days = new Set(rows.map(x => x.date)).size;
    const total = round(sum(rows, x => x.liters), 2);
    return { animal: db.get('animals', id), animal_id: id, total, days, avg: days ? round(total / days, 2) : 0 };
  }).sort((a, b) => b.total - a.total);
}

// ---------- Ração ----------
export const batchesIn = (r) => db.where('feed_batches', b => inRange(b.date, r));
export const distributionsIn = (r) => db.where('feed_distribution', d => inRange(d.date, r));
export const feedProduced = (r) => round(sum(batchesIn(r), b => b.total_kg), 2);
export const feedDistributed = (r) => round(sum(distributionsIn(r), d => d.quantity_kg), 2);
export const feedBalance = () => round(sum(db.all('feed_batches'), b => Math.max(0, num(b.balance_kg))), 2);
export function feedByDay(r, which = 'dist') {
  const src = which === 'dist' ? distributionsIn(r) : batchesIn(r);
  const g = groupBy(src, x => x.date);
  return daysOf(r).map(d => ({ date: d, kg: round(sum(g.get(d) || [], x => which === 'dist' ? x.quantity_kg : x.total_kg), 2) }));
}
// Consumo médio por animal/dia = Σ kg ÷ Σ animais tratados (por distribuição)
export function feedPerAnimal(r) {
  const d = distributionsIn(r).filter(x => num(x.animals_count) > 0);
  const animals = sum(d, x => x.animals_count);
  return animals ? round(sum(d, x => x.quantity_kg) / animals, 2) : 0;
}

// ---------- Máquinas ----------
export const servicesIn = (r) => db.where('machine_services', s => inRange(s.date, r));
export const machineHours = (r) => round(sum(servicesIn(r), s => s.hours), 2);
export function hoursByMachine(r) {
  const g = groupBy(servicesIn(r), s => s.machine_id);
  return [...g.entries()].map(([id, rows]) => ({ machine: db.get('machines', id), hours: round(sum(rows, x => x.hours), 2), services: rows.length }))
    .sort((a, b) => b.hours - a.hours);
}
export const fuelIn = (r) => db.where('fuel_records', f => inRange(f.date, r));

// ---------- Série mensal do rebanho ----------
export function herdEvolution(months = 12) {
  const out = [];
  const d = new Date(); d.setDate(1);
  for (let i = months - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i + 1, 0); // último dia do mês
    const end = toISODate(x) > today() ? today() : toISODate(x);
    out.push({ month: monthKey(end), count: herdAt(end) });
  }
  return out;
}
export function birthsDeathsByMonth(r) {
  const b = groupBy(birthsIn(r), x => monthKey(x.birth_date)), dd = groupBy(deathsIn(r), x => monthKey(x.date));
  return monthsOf(r).map(mk => ({ month: mk, births: (b.get(mk) || []).length, deaths: (dd.get(mk) || []).length }));
}
export const ageYears = (a, ref = today()) => a.birth_date ? (parseDate(ref) - parseDate(a.birth_date)) / (365.25 * 86400000) : null;
export function ageBand(a, ref) {
  const y = ageYears(a, ref); if (y == null) return 'Sem data';
  if (y < 1) return '0–12 meses'; if (y < 2) return '1–2 anos'; if (y < 4) return '2–4 anos'; if (y < 8) return '4–8 anos'; return '8+ anos';
}
export { animalName };
