/** Tema claro/escuro do tema Fóton: guardado no navegador, padrão segue o sistema. */
export type Tema = 'claro' | 'escuro';

const CHAVE = 'foton-tema';
const COR_BARRA: Record<Tema, string> = { claro: '#fafaf9', escuro: '#0c0a09' };

export function temaSalvo(): Tema {
  const salvo = localStorage.getItem(CHAVE);
  if (salvo === 'claro' || salvo === 'escuro') return salvo;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro';
}

export function aplicarTema(tema: Tema) {
  document.documentElement.dataset.tema = tema;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COR_BARRA[tema]);
}

export function salvarTema(tema: Tema) {
  localStorage.setItem(CHAVE, tema);
  aplicarTema(tema);
}
