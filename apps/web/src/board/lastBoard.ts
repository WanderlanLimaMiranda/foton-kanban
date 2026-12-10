const KEY = 'kb:last-board';

function read(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

/** Lembra o último quadro aberto em cada projeto. */
export function rememberBoard(projectId: string, boardId: string) {
  localStorage.setItem(KEY, JSON.stringify({ ...read(), [projectId]: boardId }));
}

export const lastBoardOf = (projectId: string): string | undefined => read()[projectId];
