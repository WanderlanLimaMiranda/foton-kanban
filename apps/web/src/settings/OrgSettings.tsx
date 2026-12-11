import { useIdParam } from '../components/params';
import type { Organization } from '@foton/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { keys, useOrg } from '../api/queries';
import { useAuth } from '../auth/AuthContext';
import { useToast } from '../components/Toast';
import { ErrorBox, Skeleton, errorMessage } from '../components/ui';
import { SettingsShell } from './SettingsShell';

export function OrgSettings() {
  const orgId = useIdParam('orgId');
  const org = useOrg(orgId);
  const { reloadMe } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState('');
  useEffect(() => setName(org.data?.name ?? ''), [org.data?.name]);

  const save = useMutation({
    mutationFn: () =>
      api<Organization>(`/organizations/${orgId}`, { method: 'PATCH', body: { name } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['org', orgId] });
      await queryClient.invalidateQueries({ queryKey: keys.orgs });
      await reloadMe();
      toast('Organização atualizada.', 'info');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  return (
    <SettingsShell
      ctx={{ orgId }}
      title="Organização"
      crumbs={[{ label: org.data?.name ?? '…', to: `/o/${orgId}` }]}
    >
      {org.isPending && <Skeleton />}
      {org.error && <ErrorBox error={org.error} />}
      {org.data && (
        <div className="config-pilha">
          <section className="panel">
            <h2>Geral</h2>
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate();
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
                Identificador
                <input value={org.data.slug} disabled />
              </label>
              <button
                className="button primary"
                disabled={save.isPending || !name.trim() || name === org.data.name}
              >
                Salvar
              </button>
            </form>
          </section>
          <section className="panel">
            <h2>Pessoas e projetos</h2>
            <p className="muted">
              Os componentes da organização e os papéis de cada um ficam em{' '}
              <Link to={`/o/${orgId}/componentes`}>Componentes</Link>. Projetos novos são criados em{' '}
              <Link to={`/o/${orgId}`}>Projetos</Link>.
            </p>
          </section>
        </div>
      )}
    </SettingsShell>
  );
}
