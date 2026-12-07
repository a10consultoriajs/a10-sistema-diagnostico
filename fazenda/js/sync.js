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

// ---------- Ligação obrigatória: todo aparelho com acesso fica ligado ao servidor da fazenda ----------
// Estado da ligação deste aparelho:
//  'ok'       ligado (chave do aparelho ou conta antiga)
//  'offline'  ainda não ligado e sem internet: liga sozinho quando a conexão voltar
//  'password' o servidor tem outra versão da senha: a pessoa confirma a senha
//  'unknown'  o servidor não reconhece este usuário/senha: entrar com um usuário que já está no servidor
//  'error'    outro problema (mensagem em linkError())
let link = null, linkErr = '', linkUser = null, lastUser = null, linking = null, onLink = () => { };
export const linkState = () => (server() ? link : null);
export const linkError = () => linkErr;
export const onLinkChange = (fn) => { onLink = fn; };
const setLink = (v, err = '') => { const changed = v !== link || err !== linkErr; link = v; linkErr = err; if (changed) onLink(v); return v; };
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const isNetErr = (e) => /Sem conexão/.test(e?.message || '');

// Servidor vazio: o primeiro aparelho registra o usuário (função fmr_claim; servidor antigo sem ela: null)
async function claim(srv, user) {
  try { return await rpc(srv, 'fmr_claim', { p_user: toRemote('users', user) }); }
  catch (e) { if (/ainda não foi atualizado/.test(e.message)) return null; throw e; }
}

// Liga este aparelho ao servidor com o usuário que entrou. Chamado em todo login e ao abrir o app.
// Com a senha digitada, confere no servidor; sem ela (sessão já aberta), usa a senha gravada no aparelho.
export function autoConnect(user, password = null) {
  const srv = server();
  if (!srv || !user) return Promise.resolve(setLink(null));
  lastUser = user;
  if (isAuto() && sameName(config().username, user.username)) { init(); return Promise.resolve(setLink('ok')); }
  // já tentou com este usuário nesta sessão (e não é falta de internet): não repete sem uma senha nova
  if (!password && linkUser === user.id && link && link !== 'offline' && link !== 'error') return Promise.resolve(link);
  if (linking) return linking;
  linking = (async () => {
    try {
      const salt = await rpc(srv, 'fmr_login_salt', { p_username: user.username });
      let r = null;
      if (salt && password) r = await rpc(srv, 'fmr_login', { p_username: user.username, p_hash: (await hashPassword(password, salt)).hash });
      else if (salt && salt === user.password_salt) r = await rpc(srv, 'fmr_login', { p_username: user.username, p_hash: user.password_hash });
      // servidor ainda não usado pelo login (nenhum aparelho ligado): este aparelho vira a referência
      if (!r?.token) r = await claim(srv, user);
      linkUser = user.id;
      if (r?.token) {
        saveCfg({ mode: 'token', url: srv.url, key: srv.key, token: r.token, user_id: r.user_id, username: user.username });
        init(); return setLink('ok');
      }
      if (enabled()) { init(); return setLink('ok'); } // continua com a ligação que o aparelho já tinha
      return setLink(salt && !password ? 'password' : 'unknown');
    } catch (e) {
      if (enabled()) { init(); return setLink('ok'); }
      return isNetErr(e) ? setLink('offline') : setLink('error', e.message);
    } finally { linking = null; }
  })();
  return linking;
}

// "Ligar agora" com um usuário que já funciona em outro aparelho: o servidor libera este aparelho,
// os dados dos dois lados são somados e, em seguida, a chave passa para o usuário deste aparelho.
export async function linkWithUser(username, password, me) {
  await remoteLogin(username, password);
  init(); await syncNow(true);
  if (st.error) throw new Error(st.error);
  linkUser = null; setLink('ok');
  if (me && !sameName(username, me.username)) await autoConnect(me);
  return true;
}
// Alternativa do administrador do servidor: conta de sincronização do Supabase (e-mail e senha)
export async function linkWithAccount(email, password, me) {
  const srv = server();
  email = String(email || '').trim().toLowerCase();
  let c;
  try { c = await authRequest({ url: srv.url, key: srv.key, email }, { email, password }, 'password'); }
  catch (e) {
    if (e.code === 'invalid_credentials' && password !== password.trim()) c = await authRequest({ url: srv.url, key: srv.key, email }, { email, password: password.trim() }, 'password');
    else throw e;
  }
  saveCfg({ ...c, mode: 'account' });
  init(); await syncNow(true);
  if (st.error) throw new Error(st.error);
  linkUser = null; setLink('ok');
  if (me) await autoConnect(me); // os dados já estão no servidor: passa para a chave do próprio usuário
  return true;
}
// sem internet na hora do login: liga sozinho quando a conexão voltar
window.addEventListener('online', () => { if (link === 'offline' && lastUser) autoConnect(lastUser); });

// Envia agora o que estiver pendente e diz se chegou ao servidor (ex.: acesso novo de um usuário)
export async function sendNow() {
  if (!enabled()) return false;
  await syncNow(true);
  return !st.error;
}
export async function pendingFor(table, id) { return (await db.outboxAll()).some(o => o.table === table && o.id === id); }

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

// force: espera a sincronização em andamento terminar e faz outra completa (quem chama precisa do resultado)
let running = null;
export async function syncNow(force = false) {
  if (!enabled() || (!navigator.onLine && !force)) return;
  if (running) {
    if (!force) return running;
    await running;
    if (running) return running; // outra chamada já começou uma nova rodada
  }
  running = (async () => {
    st.syncing = true; onStatus();
    try {
      // baixa primeiro (um aparelho novo recebe as configurações reais antes de enviar as suas padrão);
      // o servidor também só aceita a versão mais recente de cada registro (gatilho em schema.sql)
      await db.flush();
      await pull();
      await push();
      st.last = new Date().toISOString(); st.error = null;
    } catch (e) {
      st.error = e.message; console.warn('sync', e);
      // chave do aparelho não vale mais: refaz a ligação sozinho com o usuário que está usando o aparelho
      if (e.denied && lastUser) { localStorage.removeItem(CFG_KEY); linkUser = null; setTimeout(() => autoConnect(lastUser), 0); }
    }
    finally { st.syncing = false; running = null; onStatus(); }
  })();
  return running;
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
