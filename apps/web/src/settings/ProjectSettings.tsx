import { useIdParam } from '../components/params';
import type { BoardSummary, Project } from '@foton/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { keys, useBoards, useOrg, useProject } from '../api/queries';
import { useToast } from '../components/Toast';
import { ErrorBox, Skeleton, errorMessage } from '../components/ui';
import { SettingsShell } from './SettingsShell';

export function ProjectSettings() {
  const projectId = useIdParam('projectId');
  const project = useProject(projectId);
  const org = useOrg(project.data?.organizationId);
  const boards = useBoards(projectId);
  const queryClient = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  useEffect(() => {
    setName(project.data?.name ?? '');
    setDescription(project.data?.description ?? '');
  }, [project.data?.name, project.data?.description]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['project', projectId] });
    if (project.data)
      await queryClient.invalidateQueries({ queryKey: keys.projects(project.data.organizationId) });
  };
  const save = useMutation({
    mutationFn: (body: Partial<Pick<Project, 'name' | 'description' | 'archived'>>) =>
      api<Project>(`/projects/${projectId}`, { method: 'PATCH', body }),
    onSuccess: async (p, body) => {
      await refresh();
      if (body.archived === true) {
        toast(`Projeto ${p.name} arquivado.`, 'info');
        navigate(`/o/${p.organizationId}`);
      } else toast('Projeto atualizado.', 'info');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const setBoardArchived = useMutation({
    mutationFn: (v: { id: string; archived: boolean }) =>
      api<BoardSummary>(`/boards/${v.id}`, { method: 'PATCH', body: { archived: v.archived } }),
    onSuccess: refresh,
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const p = project.data;
  return (
    <SettingsShell
      ctx={{ projectId }}
      title="Projeto"
      crumbs={[
        { label: org.data?.name ?? '…', to: p ? `/o/${p.organizationId}` : undefined },
        { label: p?.name ?? '…', to: `/p/${projectId}` },
      ]}
    >
      {project.isPending && <Skeleton />}
      {project.error && <ErrorBox error={project.error} />}
      {p && (
        <div className="config-pilha">
          <section className="panel">
            <h2>Geral</h2>
            <form
              className="form-coluna"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate({ name, description: description.trim() || null });
              }}
            >
              <label>
                Nome
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  maxLength={120}
                />
              </label>
              <label>
                Chave dos itens
                <input value={p.key} disabled />
                <small className="muted">
                  A chave não muda: ela faz parte dos links já compartilhados.
                </small>
              </label>
              <label>
                Descrição
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={2000}
                />
              </label>
              <div>
                <button className="button primary" disabled={save.isPending || !name.trim()}>
                  Salvar
                </button>
              </div>
            </form>
          </section>
          <section className="panel">
            <h2>Quadros</h2>
            <ul className="config-lista">
              {boards.data?.map((b) => (
                <li key={b.id}>
                  <span className="config-nome">
                    {b.archived ? b.name : <Link to={`/b/${b.id}`}>{b.name}</Link>}
                    {b.archived && <span className="badge">Arquivado</span>}
                  </span>
                  <span className="muted">{b.itemCount ?? 0} itens</span>
                  {!b.archived && (
                    <Link className="button ghost" to={`/b/${b.id}/configuracoes`}>
                      Configurar
                    </Link>
                  )}
                  <button
                    type="button"
                    className="button ghost"
                    onClick={() => {
                      if (
                        b.archived ||
                        confirm(
                          `Arquivar o quadro ${b.name}? Os itens e as métricas continuam guardados.`,
                        )
                      ) {
                        setBoardArchived.mutate({ id: b.id, archived: !b.archived });
                      }
                    }}
                  >
                    {b.archived ? 'Restaurar' : 'Arquivar'}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="panel zona-perigo">
            <h2>Arquivar projeto</h2>
            <p className="muted">
              O projeto sai das listas e ninguém cria itens nele. Nada é apagado; um admin da
              organização pode restaurá-lo.
            </p>
            <button
              type="button"
              className="button danger"
              onClick={() => {
                if (confirm(`Arquivar o projeto ${p.name}?`)) save.mutate({ archived: true });
              }}
            >
              Arquivar projeto
            </button>
          </section>
        </div>
      )}
    </SettingsShell>
  );
}
