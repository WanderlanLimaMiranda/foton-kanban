const KEY = 'kb:last-project';

interface Saved {
  /** Última organização visitada. */
  lastOrg?: string;
  /** Último projeto aberto em cada organização. */
  byOrg: Record<string, string>;
}

function read(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    return { lastOrg: saved.lastOrg, byOrg: saved.byOrg ?? {} };
  } catch {
    return { byOrg: {} };
  }
}

/** Lembra onde a pessoa esteve, para os menus continuarem com as opções de lá em outras telas. */
export function rememberPlace(orgId: string, projectId?: string) {
  const { byOrg } = read();
  localStorage.setItem(
    KEY,
    JSON.stringify({ lastOrg: orgId, byOrg: projectId ? { ...byOrg, [orgId]: projectId } : byOrg }),
  );
}

export const lastOrg = (): string | undefined => read().lastOrg;
export const lastProjectOf = (orgId: string): string | undefined => read().byOrg[orgId];
