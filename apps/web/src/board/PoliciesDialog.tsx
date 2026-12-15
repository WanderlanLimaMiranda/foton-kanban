import { hasProjectRole, type Board } from '@foton/shared';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '../components/ui';
import { KIND_LABELS, STATE_LABELS } from '../settings/labels';

function Section({ title, edit, children }: { title: string; edit?: string; children: ReactNode }) {
  return (
    <section className="regras">
      <header>
        <h3>{title}</h3>
        {edit && (
          <Link to={edit} aria-label={`Editar: ${title}`}>
            Editar
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

function Rule({ title, text }: { title: string; text: string | null }) {
  if (!text) return null;
  return (
    <>
      <h5>{title}</h5>
      <p className="regra-texto">{text}</p>
    </>
  );
}

/** Todas as regras do quadro num lugar só, para qualquer pessoa do projeto consultar. */
export function PoliciesDialog({ board, onClose }: { board: Board; onClose: () => void }) {
  const settings = `/b/${board.id}/configuracoes`;
  const admin = hasProjectRole(board.myRole, 'admin');
  const columnName = (id: string | null) =>
    board.columns.find((c) => c.id === id)?.name ?? 'não definido';
  return (
    <Modal title={`Políticas do quadro ${board.name}`} onClose={onClose} drawer>
      <Section title="Regras gerais" edit={admin ? `${settings}/geral` : undefined}>
        {board.policy ? (
          <p className="regra-texto">{board.policy}</p>
        ) : (
          <p className="muted">Nenhuma regra geral cadastrada.</p>
        )}
        <p className="muted">
          Compromisso: <strong>{columnName(board.commitmentColumnId)}</strong> · Entrega:{' '}
          <strong>{columnName(board.deliveryColumnId)}</strong>
        </p>
      </Section>
      <Section title="Colunas" edit={admin ? settings : undefined}>
        <ul>
          {board.columns.map((c) => (
            <li key={c.id}>
              <h4>
                {c.name}
                <small>
                  {STATE_LABELS[c.state]} ·{' '}
                  {c.wipLimit !== null ? `limite de ${c.wipLimit}` : 'sem limite'}
                </small>
              </h4>
              <Rule title="Definição de pronto" text={c.definitionOfDone} />
              <Rule title="Política de WIP" text={c.wipPolicy} />
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Raias" edit={admin ? `${settings}/raias` : undefined}>
        <ul>
          {board.swimlanes.map((l) => (
            <li key={l.id}>
              <h4>
                {l.name}
                <small>
                  {KIND_LABELS[l.kind]}
                  {l.isDefault && ' · recebe os itens novos'}
                </small>
              </h4>
              {l.policy && <p className="regra-texto">{l.policy}</p>}
            </li>
          ))}
        </ul>
      </Section>
    </Modal>
  );
}
