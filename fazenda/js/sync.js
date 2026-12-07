// Sincronização com o servidor da fazenda (Supabase/PostgreSQL): o mesmo dado em todos os aparelhos.
// O aparelho continua sendo a fonte principal: tudo é gravado primeiro localmente (funciona offline)
// e enviado quando houver internet. Conflitos: vence a alteração mais recente (updated_at).
//
// Dois modos de acesso:
//  - "token" (automático): ao entrar com usuário e senha do sistema, o servidor confere a senha
//    (fmr_login) e devolve uma chave própria do aparelho; os dados passam por fmr_pull/fmr_push.
//  - "conta" (antigo): conta de sincronização do Supabase (e-mail/senha), acesso direto às tabelas.
import * as db from './db.js';
import { SCHEMA, columnsOf } from './schema.js';
import { server } from './server.js';
import { hashPassword } from './auth.js';

const CFG_KEY = 'fmr_sync';
let st = { syncing: false, last: null, error: null };
let timer = null, onStatus = () => { };

export const config = () => { try { return JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch { return null; } };
export const enabled = () => !!config()?.url && !!(config()?.token || config()?.refresh_token);
export const isAuto = () => config()?.mode === 'token' && !!config()?.token;
export const state = () => ({ ...st });
const saveCfg = (c) => localStorage.setItem(CFG_KEY, JSON.stringify(c));
export const disconnect = () => { localStorage.removeItem(CFG_KEY); st = { syncing: false, last: null, error: null }; onStatus(); };

// Mensagens do servidor de autenticação traduzidas, com a dica do que conferir
function authError(status, j) {
  const code = j.error_code || j.code || '';
  const msg = String(j.error_description || j.msg || j.message || '');
  const e = (text) => Object.assign(new Error(text), { code });
  if (code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) return e('E-mail ou senha da conta de sincronização não conferem com o usuário criado no Supabase (Authentication › Users). Marque "Mostrar senha" para conferir o que está no campo.');
  if (code === 'email_not_confirmed' || /not confirmed/i.test(msg)) return e('A conta de sincronização ainda não foi confirmada. No Supabase, crie o usuário de novo marcando "Auto Confirm User".');
  if (code === 'email_provider_disabled' || /logins are disabled/i.test(msg)) return e('O login por e-mail está desligado no Supabase: Authentication › Sign In / Providers › Email.');
  if (/api key/i.test(msg) || status === 401) return e('Chave pública inválida. Use a "Publishable key" (sb_publishable_…) ou a "anon public" do projeto.');
  return e(msg || `Falha na autenticação (${status})`);
}
async function authRequest(c, body, grant) {
  let r;
  try { r = await fetch(`${c.url}/auth/v1/token?grant_type=${grant}`, { method: 'POST', headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('Não foi possível acessar o servidor. Confira a URL do projeto e a internet.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw authError(r.status, j);
  return { ...c, access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in - 60) * 1000 };
}
async function token() {
  let c = config();
  if (!c) throw new Error('Sincronização não configurada');
  if (!c.access_token || Date.now() > c.expires_at) { c = await authRequest(c, { refresh_token: c.refresh_token }, 'refresh_token'); saveCfg(c); }
  return c;
}
async function api(path, opts = {}) {
  const c = await token();
  const r = await fetch(`${c.url}/rest/v1/${path}`, { ...opts, headers: { apikey: c.key, Authorization: `Bearer ${c.access_token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  if (!r.ok) { const t = await r.text(); throw new Error(`Servidor: ${r.status} ${t.slice(0, 200)}`); }
  return r.status === 204 ? null : r.json().catch(() => null);
}

// Chamada às funções do servidor (modo automático). Chaves antigas "anon" (JWT) também vão no Authorization.
async function rpc(srv, fn, body) {
  const headers = { apikey: srv.key, 'Content-Type': 'application/json' };
  if (/^eyJ/.test(srv.key)) headers.Authorization = `Bearer ${srv.key}`;
  let r;
  try { r = await fetch(`${srv.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(body) }); }
  catch { throw new Error('Sem conexão com o servidor da fazenda. Confira a internet.'); }
  if (r.ok) return r.status === 204 ? null : r.json().catch(() => null);
  const j = await r.json().catch(() => ({}));
  const msg = String(j.message || j.msg || '');
  if (r.status === 404 || j.code === 'PGRST202') throw new Error('O servidor da fazenda ainda não foi atualizado: rode o arquivo schema.sql novo no Supabase (SQL Editor).');
  if (/acesso negado/i.test(msg)) throw Object.assign(new Error('Este aparelho perdeu o acesso ao servidor (o usuário foi desativado?). Saia e entre de novo.'), { denied: true });
  if (/muitas tentativas/i.test(msg)) throw new Error('Muitas tentativas de login. Aguarde alguns minutos e tente de novo.');
  if (/api key/i.test(msg) || r.status === 401) throw new Error('A chave do servidor da fazenda é inválida (js/server.js).');
  throw new Error(`Servidor: ${r.status} ${msg.slice(0, 200)}`);
}

// Login no servidor com usuário e senha do sistema: o aparelho recebe a sua própria chave de acesso.
export async function remoteLogin(username, password) {
  const srv = server();
  if (!srv) throw new Error('Servidor da fazenda não configurado.');
  const salt = await rpc(srv, 'fmr_login_salt', { p_username: String(username).trim() });
  const bad = () => new Error('Usuário ou senha incorretos.');
  if (!salt) throw bad();
  const { hash } = await hashPassword(password, salt);
  const r = await rpc(srv, 'fmr_login', { p_username: String(username).trim(), p_hash: hash });
  if (!r?.token) throw bad();
  saveCfg({ mode: 'token', url: srv.url, key: srv.key, token: r.token, user_id: r.user_id, username: String(username).trim() });
  return r;
}

// Depois de um login local: garante que este aparelho sincronize sozinho.
// Liga o modo automático em aparelhos que já sincronizavam (conta antiga) ou, com fresh=true, em aparelho novo.
export async function ensureAuto(username, password, { fresh = false } = {}) {
  if (!server()) return false;
  // já automático com o mesmo usuário: nada a fazer (outro usuário entrou: a chave passa a ser dele)
  if (isAuto() && String(config().username || '').toLowerCase() === String(username).trim().toLowerCase()) return true;
  if (!fresh && !enabled()) return false; // aparelho só local: o administrador liga em Configurações › Sincronização
  try { await remoteLogin(username, password); init(); return true; }
  catch (e) { console.warn('sync auto', e.message); return false; }
}

async function sendRows(t, rows) {
  const c = config();
  if (c?.mode === 'token') return rpc(c, 'fmr_push', { p_token: c.token, p_table: t, p_rows: rows });
  return api(`${t}?on_conflict=id`, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) });
}
async function fetchRows(t, since) {
  const c = config();
  if (c?.mode === 'token') return rpc(c, 'fmr_pull', { p_token: c.token, p_table: t, p_since: since, p_limit: 1000 });
  return api(`${t}?synced_at=gt.${encodeURIComponent(since)}&order=synced_at.asc&limit=1000`);
}

// Linha local -> linha do servidor (colunas conhecidas + "extra" jsonb com o resto)
// Todas as linhas levam o mesmo conjunto de colunas (exigência do envio em lote do PostgREST).
function toRemote(table, row) {
  const cols = columnsOf(table), out = {}, extra = {};
  for (const c of cols) out[c] = row[c] === '' || row[c] === undefined ? null : row[c];
  for (const [k, v] of Object.entries(row)) if (!cols.includes(k) && v !== undefined) extra[k] = v;
  out.extra = Object.keys(extra).length ? extra : null;
  return out;
}
function fromRemote(row) {
  const { extra, synced_at, ...rest } = row;
  for (const k of Object.keys(rest)) if (rest[k] === null) delete rest[k];
  return { ...rest, ...(extra || {}) };
}

async function push() {
  const box = await db.outboxAll();
  if (!box.length) return 0;
  const order = Object.keys(SCHEMA);
  const byTable = new Map();
  for (const o of box) { if (!byTable.has(o.table)) byTable.set(o.table, []); byTable.get(o.table).push(o); }
  let sent = 0;
  for (const t of order) {
    const items = byTable.get(t); if (!items) continue;
    for (let i = 0; i < items.length; i += 200) {
      const chunk = items.slice(i, i + 200);
      const rows = chunk.map(o => db.get(t, o.id)).filter(Boolean).map(r => toRemote(t, r));
      if (rows.length) await sendRows(t, rows);
      await db.outboxDelete(chunk.map(o => o.k));
      sent += rows.length;
    }
  }
  return sent;
}

async function pull() {
  let got = 0;
  for (const t of Object.keys(SCHEMA)) {
    // volta 2 minutos para não perder registros gravados em transações concorrentes (reaplicar é inofensivo)
    const last = await db.metaGet('pull:' + t);
    let since = last ? new Date(new Date(last).getTime() - 120000).toISOString() : '1970-01-01T00:00:00Z';
    for (; ;) {
      const rows = await fetchRows(t, since);
      if (!rows?.length) break;
      for (const r of rows) {
        const remote = fromRemote(r);
        const local = db.get(t, remote.id);
        if (!local || (remote.updated_at || '') > (local.updated_at || '')) { db.putRaw(t, remote); got++; }
      }
      since = rows[rows.length - 1].synced_at;
      await db.metaSet('pull:' + t, since);
      if (rows.length < 1000) break;
    }
  }
  return got;
}

export async function syncNow(force = false) {
  if (!enabled() || st.syncing || (!navigator.onLine && !force)) return;
  st.syncing = true; onStatus();
  try {
    // baixa primeiro (um aparelho novo recebe as configurações reais antes de enviar as suas padrão);
    // o servidor também só aceita a versão mais recente de cada registro (gatilho em schema.sql)
    await pull();
    await push();
    st.last = new Date().toISOString(); st.error = null;
  } catch (e) { st.error = e.message; console.warn('sync', e); }
  finally { st.syncing = false; onStatus(); }
}

let listening = false;
export function init(statusCb) {
  if (statusCb) onStatus = statusCb;
  clearInterval(timer);
  if (!enabled()) return;
  syncNow();
  timer = setInterval(syncNow, 60000);
  if (!listening) {
    listening = true;
    let deb;
    db.onChange(() => { if (!enabled()) return; clearTimeout(deb); deb = setTimeout(syncNow, 5000); });
  }
}
