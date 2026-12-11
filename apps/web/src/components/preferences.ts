import type { UserPreferences } from '@foton/shared';
import { api } from '../api/client';

/** Grava preferências no servidor sem bloquear a interface; falhas não atrapalham o uso. */
export function savePreferences(preferences: UserPreferences): void {
  void api('/me', { method: 'PATCH', body: { preferences } }).catch(() => undefined);
}

const COLLAPSED_KEY = 'foton-menu-recolhido';

export const localCollapsed = (): boolean | null => {
  const v = localStorage.getItem(COLLAPSED_KEY);
  return v === null ? null : v === '1';
};

export function storeCollapsed(collapsed: boolean) {
  localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
  savePreferences({ sidebarCollapsed: collapsed });
}
