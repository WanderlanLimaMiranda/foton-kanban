import { useIdParam } from '../components/params';
import type { OrgRole, Project } from '@foton/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { keys, useOrg, useOrgMembers, useProjects } from '../api/queries';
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

function CreateProjectForm({ orgId }: { orgId: string }) {
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: () =>
      api<Project>(`/organizations/${orgId}/projects`, {
        method: 'POST',
        body: { name, key: key.toUpperCase() },
      }),
    onSuccess: async (project) => {
      await queryClient.invalidateQueries({ queryKey: keys.projects(orgId) });
      navigate(`/p/${project.id}`);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <label>
        Nome do projeto
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="Ex.: Portal do Cliente"
        />
      </label>
      <label>
        Chave
        <input
          value={key}
          onChange={(e) =>
            setKey(
              e.target.value
                .normalize('NFD')
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, '')
                .replace(/^[0-9]+/, '')
                .slice(0, 10),
            )
          }
          required
          placeholder="PC"
          minLength={2}
          maxLength={10}
          title="De 2 a 10 letras ou números, começando por letra. Ex.: PC"
          aria-describedby="key-help"
        />
        <small id="key-help" className="muted">
          Prefixo dos itens (ex.: PC-12): de 2 a 10 letras ou números, começando por letra. Não muda
          depois.
        </small>
      </label>
      <button
        className="button primary"
        disabled={create.isPending || !name.trim() || key.length < 2}
      >
        Criar projeto
      </button>
      {create.error && <p className="form-error">{errorMessage(create.error)}</p>}
    </form>
  );
}

function Components({ orgId, isAdmin }: { orgId: string; isAdmin: boolean }) {
  const members = useOrgMembers(orgId);
  const me = useMe();
  const [email, setEmail] = useState('');
  const queryClient = useQueryClient();
  const toast = useToast();
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.orgMembers(orgId) });
  const add = useMutation({
    mutationFn: () => api(`/organizations/${orgId}/members`, { method: 'POST', body: { email } }),
    onSuccess: async () => {
      setEmail('');
      await refresh();
    },
  });
  const setRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: OrgRole }) =>
      api(`/organizations/${orgId}/members/${userId}`, { method: 'PATCH', body: { role } }),
    onSuccess: refresh,
    onError: (err) => toast(errorMessage(err), 'error'),
  });
  const remove = useMutation({
    mutationFn: (userId: string) =>
      api(`/organizations/${orgId}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await refresh();
      await queryClient.invalidateQueries({ queryKey: ['project'] });
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  return (
    <section className="panel">
      <h2>Componentes</h2>
      <p className="muted">
        Pessoas da organização. Ao serem vinculadas a um projeto, passam a compor a equipe dele.
      </p>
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
                  aria-label={`Papel de ${m.name} na organização`}
                  value={m.role}
                  onChange={(e) =>
                    setRole.mutate({ userId: m.id, role: e.target.value as OrgRole })
                  }
                >
                  <option value="member">Membro</option>
                  <option value="admin">Admin</option>
                </select>
                <button
                  type="button"
                  className="button ghost danger"
                  onClick={() => {
                    if (confirm(`Remover ${m.name} da organização e de todos os projetos dela?`))
                      remove.mutate(m.id);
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
            Adicionar componente pelo e-mail
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <button className="button secondary" disabled={add.isPending || !email}>
            Adicionar
          </button>
          {add.error && <p className="form-error">{errorMessage(add.error)}</p>}
        </form>
      )}
    </section>
  );
}

export function OrgPage({ secao = 'projetos' }: { secao?: 'projetos' | 'componentes' }) {
  const orgId = useIdParam('orgId');
  const org = useOrg(orgId);
  const projects = useProjects(orgId);
  const isAdmin = org.data?.role === 'admin';

  if (org.error) {
    return (
      <Layout context={{ orgId }}>
        <ErrorBox error={org.error} />
      </Layout>
    );
  }

  const active = projects.data?.filter((p) => !p.archived) ?? [];
  return (
    <Layout
      context={{ orgId }}
      crumbs={[
        { label: org.data?.name ?? '…', to: secao === 'componentes' ? `/o/${orgId}` : undefined },
        ...(secao === 'componentes' ? [{ label: 'Componentes' }] : []),
      ]}
    >
      <section className="page">
        <h1>{org.data?.name ?? <span className="skeleton skeleton-inline" />}</h1>
        {secao === 'componentes' ? (
          <Components orgId={orgId} isAdmin={isAdmin} />
        ) : (
          <section className="panel">
            <h2>Projetos</h2>
            {projects.isPending && <Skeleton />}
            {projects.error && <ErrorBox error={projects.error} />}
            {projects.data && active.length === 0 && (
              <EmptyState title="Nenhum projeto por aqui">
                <p>
                  {isAdmin
                    ? 'Crie o primeiro projeto para montar a equipe e os quadros.'
                    : 'Você ainda não foi vinculado a nenhum projeto desta organização.'}
                </p>
              </EmptyState>
            )}
            <ul className="card-list">
              {active.map((p) => (
                <li key={p.id}>
                  <Link to={`/p/${p.id}`} className="list-card">
                    <span className="project-key">{p.key}</span>
                    <strong>{p.name}</strong>
                    <span className="muted">{ROLE_LABELS[p.myRole]}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {isAdmin && (
              <>
                <h3>Novo projeto</h3>
                <CreateProjectForm orgId={orgId} />
              </>
            )}
          </section>
        )}
      </section>
    </Layout>
  );
}
