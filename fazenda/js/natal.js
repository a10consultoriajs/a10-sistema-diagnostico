// Tema de Natal e Ano Novo: só aparência (enfeites, cores e mensagem de boas festas).
// Não grava nada no banco nem na sincronização; só guarda no aparelho o dia em que a mensagem já foi vista.
// Liga sozinho até 06/01/2027 e depois desliga sem precisar mexer em nada.
import { esc } from './util.js';

const FIM = new Date(2027, 0, 7, 0, 0, 0); // a partir de 07/01/2027 o tema some
const ANO_NOVO = 2027;

export const natalAtivo = () => new Date() < FIM;

// Cordão de luzes (enfeite fino, sem imagens)
export const luzes = (n = 18) => `<div class="natal-luzes no-print" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i style="--d:${(i % 4) * 0.45}s"></i>`).join('')}</div>`;

const arvore = (size = 64) => `<svg class="natal-arvore" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
  <path d="M32 6l4 7h-8z" fill="#E9B949"/>
  <path d="M32 12L18 30h7L14 44h9L10 56h44L41 44h9L39 30h7z" fill="#2E6B3F"/>
  <rect x="28" y="56" width="8" height="6" rx="1" fill="#6B3F26"/>
  <circle cx="26" cy="28" r="2.4" fill="#D64545"/><circle cx="37" cy="36" r="2.4" fill="#E9B949"/>
  <circle cx="24" cy="44" r="2.4" fill="#E9B949"/><circle cx="40" cy="49" r="2.4" fill="#D64545"/><circle cx="31" cy="50" r="2" fill="#fff"/>
</svg>`;

// Faixa de boas festas na tela de login
export function loginFaixa() {
  if (!natalAtivo()) return '';
  return `${luzes(16)}<div class="natal-faixa">${arvore(34)}<div><b>Feliz Natal e Próspero Ano Novo!</b><span>Boas festas da Fazenda Mar de Rosas</span></div></div>`;
}

// Neve leve, só na tela de login (desliga para quem pede menos movimento no aparelho)
export function neve() {
  if (!natalAtivo() || document.querySelector('.natal-neve')) return;
  const box = document.createElement('div'); box.className = 'natal-neve no-print'; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = Array.from({ length: 18 }, (_, i) => `<i style="left:${(i * 37) % 100}%;--t:${7 + (i % 5) * 1.6}s;--d:-${(i * 1.3) % 9}s;--s:${4 + (i % 3) * 2}px"></i>`).join('');
  document.body.appendChild(box);
}
export const tirarNeve = () => document.querySelector('.natal-neve')?.remove();

// Liga o tema na página inteira
export function aplicarTema() {
  document.body.classList.toggle('natal', natalAtivo());
}

// Faixa discreta no topo da página inicial
export function faixaInicio(nome) {
  if (!natalAtivo()) return '';
  return `<div class="natal-banner no-print">${arvore(26)}<span><b>Feliz Natal e Próspero ${ANO_NOVO}${nome ? `, ${esc(nome)}` : ''}!</b> Boas festas da equipe da Fazenda Mar de Rosas.</span></div>`;
}

// Mensagem ao entrar: aparece uma vez por dia para cada usuário neste aparelho e fecha com um toque
export function mensagemAoEntrar(user, farmName = 'Fazenda Mar de Rosas') {
  if (!natalAtivo() || !user || document.querySelector('.natal-wrap')) return;
  const hoje = new Date().toLocaleDateString('sv-SE');
  const chave = `fmr_natal_visto_${user.id}`;
  try { if (localStorage.getItem(chave) === hoje) return; } catch { }
  const nome = (user.name || '').trim().split(/\s+/)[0] || '';
  const wrap = document.createElement('div'); wrap.className = 'natal-wrap';
  wrap.innerHTML = `<div class="natal-card" role="dialog" aria-modal="true" aria-labelledby="natal-titulo">
    <div class="natal-topo">${luzes(14)}${arvore(84)}</div>
    <div class="natal-corpo">
      <h2 id="natal-titulo">Feliz Natal${nome ? `, ${esc(nome)}` : ''}!</h2>
      <p>Toda a equipe da <b>${esc(farmName)}</b> deseja a você e à sua família um <b>Feliz Natal</b> e um <b>Próspero Ano Novo</b>.</p>
      <p>Que ${ANO_NOVO} chegue com saúde, paz, fartura e muita produção. Obrigado pela confiança de sempre!</p>
      <button class="btn btn-primary btn-lg" type="button" data-ok>Obrigado! Entrar no sistema</button>
    </div></div>`;
  document.body.appendChild(wrap);
  const fechar = () => {
    try { localStorage.setItem(chave, hoje); } catch { }
    wrap.classList.add('saindo'); setTimeout(() => wrap.remove(), 180);
    document.removeEventListener('keydown', esc_);
  };
  const esc_ = (e) => { if (e.key === 'Escape') fechar(); };
  wrap.querySelector('[data-ok]').onclick = fechar;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) fechar(); });
  document.addEventListener('keydown', esc_);
  setTimeout(() => wrap.querySelector('[data-ok]')?.focus(), 50);
}
