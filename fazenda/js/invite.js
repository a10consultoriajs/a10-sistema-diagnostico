// Convite de acesso: mensagem pronta (link, usuário e senha provisória) para enviar a uma pessoa.
// O link leva os dados de conexão da sincronização, para o aparelho novo já abrir com eles preenchidos.
// O sistema não guarda senhas em texto: a senha da mensagem é sempre a provisória recém-definida.
import * as sync from './sync.js';
import { farm } from './config.js';
import { modal, icon, $, toast } from './ui.js';
import { esc } from './util.js';

const b64e = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64d = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
const appUrl = () => location.href.split('#')[0];

export function inviteLink(username, syncPassword = '') {
  const c = sync.config();
  const q = new URLSearchParams({ u: username });
  if (c?.url) q.set('s', b64e(JSON.stringify({ url: c.url, key: c.key, email: c.email, ...(syncPassword ? { pw: syncPassword } : {}) })));
  return `${appUrl()}#/convite?${q}`;
}

// Lê (e apaga do endereço) um convite aberto neste aparelho
export function readInvite() {
  if (!location.hash.startsWith('#/convite')) return null;
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  let s = null;
  try { s = q.get('s') ? JSON.parse(b64d(q.get('s'))) : null; } catch { s = null; }
  history.replaceState(null, '', location.pathname + location.search);
  return { u: q.get('u') || '', sync: s && s.url ? s : null };
}

export function accessMessage({ name, username, password, link, hasSync, syncPassword }) {
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  const conn = !hasSync ? '' : syncPassword
    ? ' Os dados de conexão já vêm preenchidos: toque em "Conectar e baixar dados".'
    : ' Os dados de conexão já vêm preenchidos: digite a senha de sincronização e toque em "Conectar e baixar dados".';
  return [
    `Olá${first ? ', ' + first : ''}! Segue o seu acesso ao sistema da ${farm().name}.`,
    '',
    `Link: ${link}`,
    `Usuário: ${username}`,
    `Senha provisória: ${password}`,
    ...(hasSync && !syncPassword ? ['Senha de sincronização: vou te mandar em outra mensagem'] : []),
    '',
    'Primeiro acesso:',
    `1. Abra o link.${conn}`,
    '2. Entre com o usuário e a senha provisória acima.',
    '3. Crie a sua senha pessoal e guarde o código de recuperação que aparecer.',
    '4. No celular, toque em "Adicionar à tela inicial" para usar como aplicativo.',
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
  const hasSync = sync.enabled();
  const first = esc(String(user.name || '').split(/\s+/)[0]);
  const m = modal({
    title: `Acesso de ${user.name}`, size: 'md',
    body: `${hasSync ? '' : `<div class="disclaimer">${icon('alert', 16)} A sincronização <b>não está ligada</b> neste aparelho. No aparelho de ${first} o sistema abriria vazio, sem os dados da fazenda. Ligue em Configurações › Sincronização antes de enviar.</div>`}
      ${hasSync ? `<label class="field" style="margin-bottom:12px"><span class="lbl">Senha de sincronização (opcional)</span>
        <input class="input" id="acc-sync" type="password" autocomplete="new-password" placeholder="Deixe em branco para mandar separada">
        <span class="hint">Se preencher, ela vai dentro do link e ${first} só precisa tocar em "Conectar". <label class="row-flex" style="gap:6px;cursor:pointer;display:inline-flex"><input type="checkbox" id="acc-show"> Mostrar</label></span></label>` : ''}
      <label class="field"><span class="lbl">Mensagem para enviar</span><textarea class="input" id="acc-msg" rows="13" readonly style="font-size:14px;line-height:1.45"></textarea></label>
      <p class="muted small" style="margin:10px 0 0">A mensagem tem a senha provisória: envie só para ${first}. No primeiro acesso, o sistema pede que ${first} crie a senha pessoal, e a provisória deixa de valer.</p>`,
    footer: `<button type="button" class="btn btn-ghost" data-close>Fechar</button><span class="grow"></span>
      <a class="btn btn-ghost" id="acc-wa" target="_blank" rel="noopener">${icon('arrowOut', 18)} Enviar pelo WhatsApp</a>
      <button type="button" class="btn btn-primary btn-lg" id="acc-copy">${icon('check', 18)} Copiar acesso</button>`,
  });
  const ta = $('#acc-msg', m.el), syncInput = $('#acc-sync', m.el);
  const build = () => {
    const sp = syncInput ? syncInput.value : '';
    const text = accessMessage({ name: user.name, username: user.username, password, link: inviteLink(user.username, sp), hasSync, syncPassword: sp });
    ta.value = text;
    $('#acc-wa', m.el).href = `https://wa.me/?text=${encodeURIComponent(text)}`;
    return text;
  };
  if (syncInput) {
    syncInput.addEventListener('input', build);
    $('#acc-show', m.el).onchange = (e) => { syncInput.type = e.target.checked ? 'text' : 'password'; };
  }
  $('#acc-copy', m.el).onclick = async () => {
    const ok = await copyText(build(), ta);
    toast(ok ? 'Acesso copiado. Agora é só colar no WhatsApp ou e-mail.' : 'Não foi possível copiar: selecione o texto e copie manualmente.', ok ? 'ok' : 'warn', 5000);
  };
  build();
  return m;
}

// Senha provisória fácil de ler e digitar no celular (letras + números)
export function suggestPassword() {
  const words = ['Rosas', 'Pasto', 'Campo', 'Leite', 'Gado', 'Safra'];
  const n = crypto.getRandomValues(new Uint32Array(2));
  return words[n[0] % words.length] + String(1000 + (n[1] % 9000));
}
