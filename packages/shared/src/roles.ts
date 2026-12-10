import type { ProjectRole } from './domain';

const RANK: Record<ProjectRole, number> = { viewer: 0, member: 1, admin: 2 };

/** Verdadeiro quando `role` tem ao menos o nível de `required`. */
export function hasProjectRole(role: ProjectRole, required: ProjectRole): boolean {
  return RANK[role] >= RANK[required];
}
