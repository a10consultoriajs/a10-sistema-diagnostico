// Convite de acesso: mensagem pronta (link, usuário e senha provisória) para enviar a uma pessoa.
// O aparelho novo se liga sozinho ao servidor da fazenda no login; o link só leva o usuário.
// O sistema não guarda senhas em texto: a senha da mensagem é sempre a provisória recém-definida.
import { server } from './server.js';
import * as sync from './sync.js';
import { farm } from './config.js';
import { modal, icon, $, toast } from './ui.js';
import { esc } from './util.js';

const b64d = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
const appUrl = () => location.href.split('#')[0];

export const inviteLink = (username) => `${appUrl()}#/convite?${new URLSearchParams({ u: username })}`;

// Lê (e apaga do endereço) um convite aberto neste aparelho
export function readInvite() {
  if (!location.hash.startsWith('#/convite')) return null;
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  let s = null;
  try { s = q.get('s') ? JSON.parse(b64d(q.get('s'))) : null; } catch { s = null; }
  history.replaceState(null, '', location.pathname + location.search);
  return { u: q.get('u') || '', sync: s && s.url ? s : null };
}

export function accessMessage({ name, username, password, link }) {
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  return [
    `Olá${first ? ', ' + first : ''}! Segue o seu acesso ao sistema da ${farm().name}.`,
    '',
    `Link: ${link}`,
    `Usuário: ${username}`,
    `Senha provisória: ${password}`,
    '',
    'Primeiro acesso:',
    '1. Abra o link e entre com o usuário e a senha provisória acima. Os dados da fazenda são baixados automaticamente.',
    '2. Crie a sua senha pessoal e guarde o código de recuperação que aparecer.',
    '3. No celular, toque em "Adicionar à tela inicial" para usar como aplicativo.',
  ].join('\n');
}

async function copyText(text, textarea) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    try { textarea.focus(); textarea.select(); return document.execCommand('copy'); } catch { return false; }
  }
}

// Janela com a mensagem pronta: copiar ou enviar pelo WhatsApp
export function showAccessModal(user, password) {
  const first = esc(String(user.name || '').split(/\s+/)[0]);
  const m = modal({
    title: `Acesso de ${user.name}`, size: 'md',
    body: `${server() ? '<div id="acc-srv"></div>' : `<div class="disclaimer">${icon('alert', 16)} Servidor da fazenda não configurado: no aparelho de ${first} o sistema abriria vazio.</div>`}
      <label class="field"><span class="lbl">Mensagem para enviar</span><textarea class="input" id="acc-msg" rows="12" readonly style="font-size:14px;line-height:1.45"></textarea></label>
      <p class="muted small" style="margin:10px 0 0">A mensagem tem a senha provisória: envie só para ${first}. No primeiro acesso, o sistema pede que ${first} crie a senha pessoal, e a provisória deixa de valer.</p>`,
    footer: `<button type="button" class="btn btn-ghost" data-close>Fechar</button><span class="grow"></span>
      <a class="btn btn-ghost" id="acc-wa" target="_blank" rel="noopener">${icon('arrowOut', 18)} Enviar pelo WhatsApp</a>
      <button type="button" class="btn btn-primary btn-lg" id="acc-copy">${icon('check', 18)} Copiar acesso</button>`,
  });
  const ta = $('#acc-msg', m.el);
  const text = accessMessage({ name: user.name, username: user.username, password, link: inviteLink(user.username) });
  ta.value = text;
  $('#acc-wa', m.el).href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  $('#acc-copy', m.el).onclick = async () => {
    const ok = await copyText(text, ta);
    toast(ok ? 'Acesso copiado. Agora é só colar no WhatsApp ou e-mail.' : 'Não foi possível copiar: selecione o texto e copie manualmente.', ok ? 'ok' : 'warn', 5000);
  };
  const box = $('#acc-srv', m.el);
  if (box) checkServer(user, box, first);
  return m;
}

// Mostra se o acesso (senha nova) já chegou ao servidor: só então funciona no aparelho da pessoa
async function checkServer(user, box, first) {
  const set = (cls, html) => { box.className = cls; box.style.margin = '0 0 12px'; box.innerHTML = html; };
  if (!sync.enabled()) {
    return set('disclaimer', `${icon('alert', 16)} <b>Este aparelho ainda não está ligado ao servidor da fazenda</b>, então este acesso <b>ainda não funciona</b> no aparelho de ${first}. Feche esta janela, toque em <b>Ligar agora</b> no aviso do topo e depois use "Copiar acesso" de novo.`);
  }
  set('form-intro', `${icon('refresh', 16)} Enviando o acesso ao servidor da fazenda…`);
  const ok = (await sync.sendNow()) && !(await sync.pendingFor('users', user.id));
  if (ok) set('form-intro', `${icon('check', 16)} <b>Acesso liberado no servidor.</b> Pode enviar: ${first} já consegue entrar de qualquer aparelho.`);
  else set('disclaimer', `${icon('alert', 16)} <b>O acesso ainda não chegou ao servidor</b> (${esc(sync.state().error || 'sem internet?')}). Ele é enviado sozinho quando a conexão voltar; espere o ícone do topo parar de mostrar "Sincronizando" antes de mandar a mensagem.`);
}

// Senha provisória fácil de ler e digitar no celular (letras + números)
export function suggestPassword() {
  const words = ['Rosas', 'Pasto', 'Campo', 'Leite', 'Gado', 'Safra'];
  const n = crypto.getRandomValues(new Uint32Array(2));
  return words[n[0] % words.length] + String(1000 + (n[1] % 9000));
}
