const KEY = 'kb:last-project';

interface Saved {
  /** Último projeto aberto em qualquer organização. */
  last?: string;
  byOrg: Record<string, string>;
}

function read(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    return { last: saved.last, byOrg: saved.byOrg ?? {} };
  } catch {
    return { byOrg: {} };
  }
}

/** Lembra o último projeto aberto, para o menu continuar com as opções dele fora do projeto. */
export function rememberProject(orgId: string, projectId: string) {
  const byOrg = { ...read().byOrg, [orgId]: projectId };
  localStorage.setItem(KEY, JSON.stringify({ last: projectId, byOrg }));
}

/** Último projeto da organização; sem organização, o último aberto. */
export const lastProjectOf = (orgId?: string): string | undefined => {
  const saved = read();
  return orgId ? saved.byOrg[orgId] : saved.last;
};
