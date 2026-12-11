import { useIdParam } from '../components/params';
import type { BoardSummary, ProjectRole } from '@foton/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import {
  keys,
  useBoards,
  useOrg,
  useOrgMembers,
  useProject,
  useProjectMembers,
} from '../api/queries';
import { useMe } from '../auth/AuthContext';
import { Layout } from '../components/Layout';
import { useToast } from '../components/Toast';
import {
  Avatar,
  EmptyState,
  ErrorBox,
  ROLE_LABELS,
  Skeleton,
  errorMessage,
} from '../components/ui';
import { lastBoardOf } from '../board/lastBoard';

function Team({
  projectId,
  orgId,
  isAdmin,
}: {
  projectId: string;
  orgId: string;
  isAdmin: boolean;
}) {
  const members = useProjectMembers(projectId);
  const orgMembers = useOrgMembers(orgId);
  const me = useMe();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<ProjectRole>('member');
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.projectMembers(projectId) });

  const add = useMutation({
    mutationFn: () =>
      api(`/projects/${projectId}/members`, { method: 'POST', body: { userId, role } }),
    onSuccess: async () => {
      setUserId('');
      await refresh();
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });
  const change = useMutation({
    mutationFn: (v: { userId: string; role: ProjectRole }) =>
      api(`/projects/${projectId}/members/${v.userId}`, {
        method: 'PATCH',
        body: { role: v.role },
      }),
    onSuccess: refresh,
    onError: (err) => toast(errorMessage(err), 'error'),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/projects/${projectId}/members/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await refresh();
      await queryClient.invalidateQueries({ queryKey: ['board'] });
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  const inTeam = new Set(members.data?.map((m) => m.id));
  const candidates = orgMembers.data?.filter((m) => !inTeam.has(m.id)) ?? [];

  return (
    <section className="panel">
      <h2>Equipe</h2>
      {members.isPending && <Skeleton />}
      {members.error && <ErrorBox error={members.error} />}
      <ul className="member-list">
        {members.data?.map((m) => (
          <li key={m.id}>
            <Avatar user={m} />
            <span className="member-name">
              {m.name}
              <small className="muted">{m.email}</small>
            </span>
            {isAdmin && m.id !== me.id ? (
              <>
                <select
                  aria-label={`Papel de ${m.name} no projeto`}
                  value={m.role}
                  onChange={(e) =>
                    change.mutate({ userId: m.id, role: e.target.value as ProjectRole })
                  }
                >
                  <option value="viewer">Leitor</option>
                  <option value="member">Membro</option>
                  <option value="admin">Admin</option>
                </select>
                <button
                  type="button"
                  className="button ghost danger"
                  onClick={() => {
                    if (
                      confirm(
                        `Remover ${m.name} da equipe? Os itens dessa pessoa ficarão sem responsável.`,
                      )
                    ) {
                      remove.mutate(m.id);
                    }
                  }}
                >
                  Remover
                </button>
              </>
            ) : (
              <span className="badge">{ROLE_LABELS[m.role]}</span>
            )}
          </li>
        ))}
      </ul>
      {isAdmin && (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <label>
            Vincular componente
            <select value={userId} onChange={(e) => setUserId(e.target.value)} required>
              <option value="">
                {candidates.length
                  ? 'Escolha uma pessoa'
                  : 'Todos os componentes já estão na equipe'}
              </option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.email})
                </option>
              ))}
            </select>
          </label>
          <label>
            Papel
            <select value={role} onChange={(e) => setRole(e.target.value as ProjectRole)}>
              <option value="viewer">Leitor</option>
              <option value="member">Membro</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <button className="button secondary" disabled={!userId || add.isPending}>
            Vincular
          </button>
        </form>
      )}
    </section>
  );
}

export function ProjectPage({ secao = 'visao' }: { secao?: 'visao' | 'equipe' }) {
  const projectId = useIdParam('projectId');
  const project = useProject(projectId);
  const org = useOrg(project.data?.organizationId);
  const boards = useBoards(projectId);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const isAdmin = project.data?.myRole === 'admin';
  const last = lastBoardOf(projectId);

  const create = useMutation({
    mutationFn: () =>
      api<BoardSummary>(`/projects/${projectId}/boards`, { method: 'POST', body: { name } }),
    onSuccess: async (board) => {
      await queryClient.invalidateQueries({ queryKey: keys.boards(projectId) });
      navigate(`/b/${board.id}`);
    },
  });

  if (project.error) {
    return (
      <Layout context={{ projectId }}>
        <ErrorBox error={project.error} />
      </Layout>
    );
  }
  const p = project.data;
  const activeBoards = boards.data?.filter((b) => !b.archived) ?? [];

  return (
    <Layout
      context={{ projectId }}
      crumbs={[
        { label: org.data?.name ?? '…', to: p ? `/o/${p.organizationId}` : undefined },
        { label: p?.name ?? '…', to: secao === 'equipe' ? `/p/${projectId}` : undefined },
        ...(secao === 'equipe' ? [{ label: 'Equipe' }] : []),
      ]}
    >
      <section className="page">
        <h1>
          {p ? (
            <>
              <span className="project-key">{p.key}</span> {p.name}
            </>
          ) : (
            <span className="skeleton skeleton-inline" />
          )}
        </h1>
        {p?.description && <p className="muted">{p.description}</p>}
        {secao === 'equipe' ? (
          p && <Team projectId={projectId} orgId={p.organizationId} isAdmin={isAdmin} />
        ) : (
          <section className="panel">
            <h2>Quadros</h2>
            {boards.isPending && <Skeleton />}
            {boards.data && activeBoards.length === 0 && (
              <EmptyState title="Nenhum quadro ainda">
                <p>
                  {isAdmin
                    ? 'Crie um quadro: ele já vem com as oito colunas padrão, do Backlog ao Concluído.'
                    : 'Um admin do projeto precisa criar o primeiro quadro.'}
                </p>
              </EmptyState>
            )}
            <ul className="card-list">
              {activeBoards.map((b) => (
                <li key={b.id}>
                  <Link to={`/b/${b.id}`} className="list-card">
                    <strong>{b.name}</strong>
                    {b.itemCount !== undefined && (
                      <span className="muted">{b.itemCount} itens</span>
                    )}
                    {last === b.id && <span className="badge">Último aberto</span>}
                  </Link>
                </li>
              ))}
            </ul>
            {isAdmin && (
              <form
                className="inline-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  create.mutate();
                }}
              >
                <label>
                  Novo quadro
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    placeholder="Ex.: Sustentação"
                  />
                </label>
                <button className="button primary" disabled={!name.trim() || create.isPending}>
                  Criar quadro
                </button>
                {create.error && <p className="form-error">{errorMessage(create.error)}</p>}
              </form>
            )}
          </section>
        )}
      </section>
    </Layout>
  );
}
