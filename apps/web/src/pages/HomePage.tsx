import type { Organization } from '@foton/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { keys, useOrgs } from '../api/queries';
import { useAuth } from '../auth/AuthContext';
import { Layout } from '../components/Layout';
import { EmptyState, ErrorBox, ROLE_LABELS, Skeleton, errorMessage } from '../components/ui';

/** Normaliza enquanto a pessoa digita: deixa um hífen no fim para ela continuar a palavra. */
const typingSlug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 60);

const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

function CreateOrgForm() {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { reloadMe } = useAuth();
  const create = useMutation({
    mutationFn: () =>
      api<Organization>('/organizations', {
        method: 'POST',
        body: { name, slug: slugTouched ? slugify(slug) : slugify(name) },
      }),
    onSuccess: async (org) => {
      await queryClient.invalidateQueries({ queryKey: keys.orgs });
      await reloadMe();
      navigate(`/o/${org.id}`);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };
  return (
    <form className="inline-form" onSubmit={submit}>
      <label>
        Nome da organização
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="Ex.: Foton"
        />
      </label>
      <label>
        Identificador
        <input
          value={slugTouched ? slug : slugify(name)}
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(typingSlug(e.target.value));
          }}
          required
          minLength={2}
          maxLength={60}
          pattern="[a-z0-9]+(-[a-z0-9]+)*-?"
          title="Letras minúsculas sem acento, números e hífen entre as partes. Ex.: foton-la"
          aria-describedby="slug-help"
        />
        <small id="slug-help" className="muted">
          Endereço curto da organização: letras minúsculas sem acento, números e hífen (ex.:
          foton-la). Maiúsculas, acentos e espaços são convertidos ao digitar.
        </small>
      </label>
      <button className="button primary" disabled={create.isPending || !name.trim()}>
        Criar organização
      </button>
      {create.error && <p className="form-error">{errorMessage(create.error)}</p>}
    </form>
  );
}

export function HomePage() {
  const orgs = useOrgs();
  return (
    <Layout crumbs={[{ label: 'Organizações' }]}>
      <section className="page">
        <h1>Suas organizações</h1>
        {orgs.isPending && <Skeleton />}
        {orgs.error && <ErrorBox error={orgs.error} onRetry={() => void orgs.refetch()} />}
        {orgs.data && orgs.data.length === 0 && (
          <EmptyState title="Você ainda não participa de nenhuma organização">
            <p>
              Crie uma organização para começar. Depois você cria projetos, vincula pessoas e monta
              os quadros. Se alguém já te convidou, peça para te adicionar como componente usando o
              seu e-mail.
            </p>
          </EmptyState>
        )}
        {orgs.data && orgs.data.length > 0 && (
          <ul className="card-list">
            {orgs.data.map((o) => (
              <li key={o.id}>
                <Link to={`/o/${o.id}`} className="list-card">
                  <strong>{o.name}</strong>
                  <span className="muted">{ROLE_LABELS[o.role]}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <h2>Nova organização</h2>
        <CreateOrgForm />
      </section>
    </Layout>
  );
}
