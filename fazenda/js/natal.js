// Foguetinhos de Ano Novo: só enfeite, sem nenhuma mensagem escrita.
// Não grava nada no banco nem na sincronização. Somem sozinhos a partir de 07/01/2027.
// (O tema de Natal com mensagens foi retirado em 28/12/2026 a pedido.)

const FIM = new Date(2027, 0, 7, 0, 0, 0);
const CORES = ['#E9B949', '#F3EFE4', '#E46B6B', '#7FC8A9', '#8DB7F0', '#F2A65A'];

export const natalAtivo = () => new Date() < FIM;

// Um estouro: 12 raios saindo do centro, com cor, tamanho e atraso próprios
const fogo = ({ x, y, s, c, d }) => `<span class="fogo" style="--x:${x}%;--y:${y}%;--s:${s}px;--c:${c};--d:${d}s">${Array.from({ length: 12 }, (_, k) => `<i style="--r:${k * 30}deg"></i>`).join('')}</span>`;
const grupo = (cls, itens) => `<div class="fogos ${cls} no-print" aria-hidden="true">${itens.map(fogo).join('')}</div>`;

export function aplicarTema() {
  document.body.classList.toggle('ano-novo', natalAtivo());
}

// Tela de entrada: alguns estouros no fundo, atrás do quadro de login
export function fogosLogin() {
  if (!natalAtivo() || document.querySelector('.fogos-login')) return;
  const box = document.createElement('div');
  box.innerHTML = grupo('fogos-login', [
    { x: 12, y: 16, s: 110, c: CORES[0], d: 0 }, { x: 86, y: 12, s: 130, c: CORES[2], d: 0.9 }, { x: 20, y: 72, s: 90, c: CORES[3], d: 1.7 },
    { x: 80, y: 66, s: 120, c: CORES[4], d: 2.4 }, { x: 50, y: 8, s: 80, c: CORES[5], d: 1.3 }, { x: 6, y: 44, s: 70, c: CORES[1], d: 2.8 }, { x: 94, y: 40, s: 80, c: CORES[0], d: 0.4 },
  ]);
  document.body.appendChild(box.firstChild);
}
export const tirarFogosLogin = () => document.querySelector('.fogos-login')?.remove();

// Menu lateral: dois estouros pequenos nos cantos da logo
export const fogosMenu = () => natalAtivo() ? grupo('', [{ x: 10, y: 30, s: 46, c: CORES[0], d: 0.5 }, { x: 90, y: 62, s: 52, c: CORES[2], d: 1.8 }]) : '';

// Tela de início: faixa fina só com foguetinhos, sem texto
export const faixaInicio = () => natalAtivo() ? `<div class="fogos-faixa no-print" aria-hidden="true">${grupo('', [
  { x: 10, y: 50, s: 54, c: CORES[0], d: 0 }, { x: 28, y: 40, s: 44, c: CORES[2], d: 1.1 }, { x: 48, y: 55, s: 58, c: CORES[3], d: 0.5 },
  { x: 67, y: 42, s: 46, c: CORES[4], d: 1.9 }, { x: 88, y: 52, s: 56, c: CORES[5], d: 0.8 },
])}</div>` : '';
