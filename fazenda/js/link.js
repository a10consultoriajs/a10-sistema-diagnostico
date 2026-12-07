// Ligação deste aparelho ao servidor da fazenda: aviso fixo enquanto não estiver ligado e as telas para ligar.
// A sincronização é obrigatória: não existe opção de desligar. Normalmente tudo acontece sozinho no login;
// estas telas só aparecem quando o servidor não reconhece o usuário/senha deste aparelho.
import * as sync from './sync.js';
import { currentUser } from './auth.js';
import { icon, $, openForm, toast } from './ui.js';
import { esc } from './util.js';

const showToggle = (names) => (v, api, ch) => { if (ch === 'show') api.el.querySelectorAll(names.map(n => `[data-f="${n}"] input`).join(',')).forEach(i => { i.type = v.show ? 'text' : 'password'; }); };

// Aviso no topo das páginas (vazio quando está tudo ligado)
export function linkBanner() {
  const s = sync.linkState();
  if (!s || s === 'ok') return '';
  const box = (style, ico, html, btn = '') => `<div class="demo-banner no-print" style="${style}">${icon(ico, 18)}<span>${html}</span>${btn}</div>`;
  const rose = 'background:var(--rose-100);border-color:var(--rose-200);color:var(--rose-700)';
  if (s === 'offline') return box('', 'wifiOff', '<b>Sem internet:</b> este aparelho ainda não está ligado ao servidor da fazenda. Ele se liga sozinho quando a internet voltar — os lançamentos ficam guardados.');
  if (s === 'password') return box('', 'shield', '<b>Confirme a sua senha</b> para ligar este aparelho ao servidor da fazenda.', '<button class="btn btn-sm btn-ghost" data-link="pw">Confirmar senha</button>');
  if (s === 'error') return box(rose, 'alert', `<b>Este aparelho não conseguiu se ligar ao servidor da fazenda.</b> ${esc(sync.linkError())}`, '<button class="btn btn-sm btn-ghost" data-link="retry">Tentar de novo</button>');
  return box(rose, 'alert', '<b>Este aparelho ainda não está ligado ao servidor da fazenda.</b> O que for lançado aqui não aparece nos outros aparelhos (e quem recebeu acesso por aqui não consegue entrar).', '<button class="btn btn-sm btn-primary" data-link="go">Ligar agora</button>');
}
export function bindLinkBanner(root, done = () => { }) {
  root.querySelectorAll('[data-link]').forEach(b => b.onclick = () => {
    const a = b.dataset.link;
    if (a === 'pw') return confirmPasswordDialog(done);
    if (a === 'retry') { b.disabled = true; return sync.autoConnect(currentUser()).then(done); }
    openLinkDialog(done);
  });
}

// O servidor tem outra versão da senha deste usuário: a pessoa digita a senha e o servidor confere
export function confirmPasswordDialog(done = () => { }) {
  const me = currentUser();
  openForm({
    title: 'Ligar ao servidor da fazenda', size: 'sm',
    intro: `Digite a senha de <b>${esc(me.username)}</b>. Ela é conferida no servidor da fazenda, que libera este aparelho.`,
    fields: [{ name: 'pw', label: 'Sua senha', type: 'password', required: true, autofocus: true }, { name: 'show', label: 'Mostrar senha', type: 'checkbox' }],
    onChange: showToggle(['pw']),
    submitLabel: 'Ligar',
    onSubmit: async (v) => {
      const s = await sync.autoConnect(me, v.pw);
      done(s);
      if (s === 'ok') { toast('Aparelho ligado ao servidor da fazenda.', 'ok'); return; }
      if (s === 'unknown') { setTimeout(() => openLinkDialog(done), 50); return; }
      throw new Error(s === 'offline' ? 'Sem internet. Tente de novo quando a conexão voltar.' : sync.linkError() || 'Não foi possível ligar.');
    },
  });
}

// O servidor não reconhece o usuário/senha deste aparelho (dados criados só aqui):
// entra com um usuário que já funciona em outro aparelho, e os dados dos dois lados são somados.
export function openLinkDialog(done = () => { }) {
  const me = currentUser();
  const f = openForm({
    title: 'Ligar este aparelho ao servidor da fazenda', size: 'sm',
    intro: `O servidor da fazenda ainda não reconhece <b>${esc(me.username)}</b> com a senha deste aparelho (os dados daqui ainda não foram enviados).<br><br>
      Entre com um <b>usuário e senha que já funcionam em outro aparelho</b> (por exemplo, o administrador). Os dados deste aparelho são enviados e somados aos do servidor — nada é apagado.`,
    values: { u: me.username },
    fields: [
      { name: 'u', label: 'Usuário que já usa o sistema em outro aparelho', required: true },
      { name: 'pw', label: 'Senha desse usuário', type: 'password', required: true },
      { name: 'show', label: 'Mostrar senha', type: 'checkbox' },
    ],
    onChange: showToggle(['pw']),
    submitLabel: 'Ligar e enviar os dados',
    onSubmit: async (v) => {
      await sync.linkWithUser(v.u.trim(), v.pw, me);
      done('ok'); toast('Aparelho ligado. Os dados deste aparelho foram enviados ao servidor da fazenda.', 'ok', 6000);
    },
  });
  const el = f?.el || document.querySelector('.modal');
  const intro = el?.querySelector('.form-intro');
  if (intro) {
    intro.insertAdjacentHTML('beforeend', '<br><br><button type="button" class="link-btn small" id="link-acc" style="font-weight:600">Ninguém tem acesso em outro aparelho? Usar a conta do servidor (Supabase)</button>');
    $('#link-acc', el).onclick = () => { el.querySelector('[data-close]')?.click(); setTimeout(() => accountDialog(done), 50); };
  }
}

// Administrador do servidor: e-mail e senha da conta de sincronização criada no Supabase (Authentication › Users)
function accountDialog(done) {
  const me = currentUser();
  openForm({
    title: 'Conta do servidor da fazenda', size: 'sm',
    intro: 'Use o <b>e-mail e a senha da conta de sincronização</b> criada no Supabase (Authentication › Users). Depois de ligado, os dados deste aparelho vão para o servidor e os próximos acessos funcionam só com usuário e senha do sistema.',
    fields: [
      { name: 'email', label: 'E-mail da conta', type: 'email', required: true },
      { name: 'pw', label: 'Senha da conta', type: 'password', required: true },
      { name: 'show', label: 'Mostrar senha', type: 'checkbox' },
    ],
    onChange: showToggle(['pw']),
    submitLabel: 'Ligar e enviar os dados',
    onSubmit: async (v) => {
      await sync.linkWithAccount(v.email, v.pw, me);
      done('ok'); toast('Aparelho ligado. Os dados deste aparelho foram enviados ao servidor da fazenda.', 'ok', 6000);
    },
  });
}
