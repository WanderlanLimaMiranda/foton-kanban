import {
  METRICS_DEFAULT_DAYS,
  METRICS_PRESETS,
  WORK_ITEM_TYPES,
  hasProjectRole,
  metricsQuerySchema,
  type AgingItem,
  type BoardMetrics,
  type DurationStats,
  type MetricsQuery,
} from '@foton/shared';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  useBoard,
  useBoardMetrics,
  useBoards,
  useOrg,
  useProject,
  useProjectMembers,
} from '../api/queries';
import { rememberBoard } from '../board/lastBoard';
import { TYPE_LABELS, formatHours } from '../board/model';
import { Icon } from '../components/icons';
import { Layout } from '../components/Layout';
import { useIdParam } from '../components/params';
import { EmptyState, ErrorBox, Skeleton } from '../components/ui';
import { DeliveryChart, FlowChart, ThroughputChart, WipChart } from './charts';
import {
  columnLabel,
  formatCount,
  formatDay,
  formatDays,
  formatFullDay,
  formatInstant,
  formatNumber,
  formatPercent,
  today,
} from './format';

const QUERY_KEYS = ['days', 'from', 'to', 'type', 'laneId', 'assignee'] as const;

/** Período e filtros guardados na URL: o link compartilhado abre a mesma visão. */
function useMetricsQuery() {
  const [params, setParams] = useSearchParams();
  const raw = QUERY_KEYS.map((k) => `${k}=${params.get(k) ?? ''}`).join('&');
  const query = useMemo<MetricsQuery>(() => {
    const entries = [...new URLSearchParams(raw)].filter(([, v]) => v);
    const parsed = metricsQuerySchema.safeParse(Object.fromEntries(entries));
    return parsed.success ? parsed.data : {};
  }, [raw]);
  const set = (patch: Partial<Record<(typeof QUERY_KEYS)[number], string | undefined>>) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        for (const [k, v] of Object.entries(patch)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      },
      { replace: true },
    );
  return [query, set] as const;
}

const toSearch = (query: MetricsQuery) =>
  new URLSearchParams(
    Object.entries(query)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)]),
  ).toString();

function Tile({ label, help, value, note }: Record<'label' | 'help' | 'value' | 'note', string>) {
  return (
    <div className="numero" title={help}>
      <dt>{label}</dt>
      <dd>
        <strong>{value}</strong>
        <small>{note}</small>
      </dd>
    </div>
  );
}

const durationTile = (s: DurationStats) =>
  s.median === null || s.p85 === null
    ? { value: '—', note: 'Nenhum item no período' }
    : {
        value: formatDays(s.median),
        note: `85% em até ${formatDays(s.p85)} · ${formatCount(s.count, 'item', 'itens')}`,
      };

function Panel({
  title,
  help,
  wide = false,
  table,
  children,
}: {
  title: string;
  help: string;
  wide?: boolean;
  /** Os mesmos dados em tabela. */
  table?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`painel${wide ? ' painel-largo' : ''}`}>
      <h2>{title}</h2>
      <p className="muted">{help}</p>
      {children}
      {table && (
        <details>
          <summary>Ver como tabela</summary>
          <div className="tabela-rolagem">{table}</div>
        </details>
      )}
    </section>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <table className="tabela">
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={i} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, k) => (
              <td key={k}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AgingList({
  items,
  boardId,
  empty,
}: {
  items: AgingItem[];
  boardId: string;
  empty: string;
}) {
  if (items.length === 0) return <p className="painel-vazio">{empty}</p>;
  return (
    <ul className="painel-lista">
      {items.map((i) => (
        <li key={i.id}>
          <Link to={`/b/${boardId}?item=${i.id}`}>
            <span className="card-key">{i.key}</span>
            <span className="painel-titulo">{i.title}</span>
          </Link>
          <small className="muted">{i.columnName}</small>
          <strong title={`Desde ${formatInstant(i.since)}`}>{formatDays(i.days)}</strong>
        </li>
      ))}
    </ul>
  );
}

function PeriodPicker({
  query,
  onChange,
}: {
  query: MetricsQuery;
  onChange: (p: { days?: string; from?: string; to?: string }) => void;
}) {
  const custom = Boolean(query.from);
  const [open, setOpen] = useState(custom);
  const [from, setFrom] = useState(query.from ?? '');
  const [to, setTo] = useState(query.to ?? '');
  const [error, setError] = useState('');
  useEffect(() => {
    setFrom(query.from ?? '');
    setTo(query.to ?? '');
    setOpen(Boolean(query.from));
  }, [query.from, query.to]);
  const days = custom ? null : (query.days ?? METRICS_DEFAULT_DAYS);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    const parsed = metricsQuerySchema.safeParse({ from, to });
    if (!parsed.success) return setError(parsed.error.issues[0]!.message);
    setError('');
    onChange({ from, to, days: undefined });
  };
  return (
    <>
      <div className="visoes" role="group" aria-label="Período">
        {METRICS_PRESETS.map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={days === d && !open}
            onClick={() => {
              setOpen(false);
              onChange({ days: String(d), from: undefined, to: undefined });
            }}
          >
            {d} dias
          </button>
        ))}
        <button type="button" aria-pressed={open} onClick={() => setOpen(true)}>
          Outro período
        </button>
      </div>
      {open && (
        <form className="periodo" onSubmit={apply}>
          <input
            type="date"
            aria-label="Início do período"
            value={from}
            max={today()}
            required
            onChange={(e) => setFrom(e.target.value)}
          />
          <span>a</span>
          <input
            type="date"
            aria-label="Fim do período"
            value={to}
            max={today()}
            required
            onChange={(e) => setTo(e.target.value)}
          />
          <button className="button secondary">Aplicar</button>
          {error && (
            <small role="alert" className="periodo-erro">
              {error}
            </small>
          )}
        </form>
      )}
    </>
  );
}

function Dashboard({
  metrics: m,
  boardId,
  projectId,
}: {
  metrics: BoardMetrics;
  boardId: string;
  projectId: string;
}) {
  const { hours } = m;
  const hasItems = m.flow.some((d) => d.counts.some((n) => n > 0));
  const hasHours = hours.completedEstimated + hours.completedWork + hours.remainingInProgress > 0;
  return (
    <>
      <dl className="numeros">
        <Tile
          label="Tempo de entrega"
          help="Do ponto de compromisso ao ponto de entrega (lead time). Mediana dos itens entregues no período."
          {...durationTile(m.leadTime)}
        />
        <Tile
          label="Tempo de ciclo"
          help="Da primeira coluna em andamento até a conclusão (cycle time). Mediana dos itens concluídos no período."
          {...durationTile(m.cycleTime)}
        />
        <Tile
          label="Tempo total"
          help="Da criação do item até a conclusão (lead time do sistema). Mediana dos itens concluídos no período."
          {...durationTile(m.systemLeadTime)}
        />
        <Tile
          label="Concluídos"
          help="Itens concluídos no período e a média por semana (vazão)."
          value={String(m.completed)}
          note={
            m.perWeek === null
              ? 'Menos de uma semana de dados'
              : `${formatNumber(m.perWeek)} por semana`
          }
        />
        <Tile
          label="Em andamento"
          help="Itens assumidos e ainda não entregues, agora."
          value={String(m.wipNow)}
          note="Agora"
        />
        <Tile
          label="Opções"
          help="Itens antes do ponto de compromisso, agora."
          value={String(m.optionsNow)}
          note={
            m.discardRate === null || m.discardedCount === 0
              ? 'Agora'
              : `Agora · ${formatPercent(m.discardRate)} descartadas no período`
          }
        />
      </dl>

      <div className="paineis">
        <Panel
          wide
          title="Fluxo cumulativo"
          help="Quantos itens havia em cada coluna no fim de cada dia. Faixa que engorda é fila se formando."
          table={
            hasItems && (
              <DataTable
                head={['Dia', ...m.columns.map(columnLabel)]}
                rows={[...m.flow].reverse().map((d) => [formatFullDay(d.date), ...d.counts])}
              />
            )
          }
        >
          {!hasItems ? (
            <p className="painel-vazio">Nenhum item no quadro neste período.</p>
          ) : m.flow.length < 2 ? (
            <p className="painel-vazio">
              O gráfico aparece a partir do segundo dia de dados. Os números de hoje já estão na
              tabela.
            </p>
          ) : (
            <FlowChart metrics={m} />
          )}
        </Panel>

        <Panel
          title="Tempo de entrega por item"
          help="Cada ponto é um item entregue. Clique para abrir."
          table={
            m.deliveries.length > 0 && (
              <DataTable
                head={['Item', 'Título', 'Entregue em', 'Tempo']}
                rows={[...m.deliveries]
                  .reverse()
                  .map((d) => [
                    <Link to={`/b/${boardId}?item=${d.id}`}>{d.key}</Link>,
                    d.title,
                    formatInstant(d.deliveredAt),
                    formatDays(d.days),
                  ])}
              />
            )
          }
        >
          {m.deliveries.length === 0 ? (
            <p className="painel-vazio">Nenhum item entregue no período.</p>
          ) : (
            <DeliveryChart metrics={m} boardId={boardId} />
          )}
        </Panel>

        <Panel
          title="Concluídos por semana"
          help="Semanas de segunda a domingo. A primeira e a última podem estar incompletas."
          table={
            m.completed > 0 && (
              <DataTable
                head={['Semana', 'Concluídos']}
                rows={[...m.weeks]
                  .reverse()
                  .map((w) => [`${formatDay(w.start)} a ${formatDay(w.end)}`, w.count])}
              />
            )
          }
        >
          {m.completed === 0 ? (
            <p className="painel-vazio">Nenhum item concluído no período.</p>
          ) : (
            <ThroughputChart metrics={m} />
          )}
        </Panel>

        <Panel
          title="Ocupação das colunas"
          help="Média de itens no fim de cada dia. A barra cheia é o limite de WIP da coluna."
          table={
            hasItems && (
              <DataTable
                head={['Coluna', 'Média', 'Máximo', 'Limite']}
                rows={m.columns
                  .filter((c) => c.zone !== 'delivered')
                  .map((c) => [
                    columnLabel(c),
                    formatNumber(c.average ?? 0),
                    c.max ?? 0,
                    c.wipLimit ?? '—',
                  ])}
              />
            )
          }
        >
          {hasItems ? (
            <WipChart metrics={m} />
          ) : (
            <p className="painel-vazio">Nenhum item no quadro neste período.</p>
          )}
        </Panel>

        <Panel title="Em andamento há mais tempo" help="Tempo desde o compromisso, agora.">
          <AgingList
            items={m.oldestInProgress}
            boardId={boardId}
            empty="Nenhum item em andamento agora."
          />
        </Panel>

        <Panel
          title="Opções esperando há mais tempo"
          help="Tempo desde a entrada no quadro, agora."
        >
          <AgingList
            items={m.oldestOptions}
            boardId={boardId}
            empty="Nenhuma opção esperando agora."
          />
        </Panel>

        <Panel
          title="Descartados no período"
          help="Opções descartadas antes do compromisso, com o motivo."
        >
          {m.discarded.length === 0 ? (
            <p className="painel-vazio">Nenhum item descartado no período.</p>
          ) : (
            <>
              <ul className="painel-lista">
                {m.discarded.map((i) => (
                  <li key={i.id}>
                    <Link
                      to={`/p/${projectId}/itens?status=discarded&boardId=${boardId}&q=${encodeURIComponent(i.key)}`}
                    >
                      <span className="card-key">{i.key}</span>
                      <span className="painel-titulo">{i.title}</span>
                    </Link>
                    <small className="muted">{i.reason}</small>
                    <strong>{formatInstant(i.discardedAt)}</strong>
                  </li>
                ))}
              </ul>
              {m.discardedCount > m.discarded.length && (
                <p className="muted">
                  Mostrando os {m.discarded.length} mais recentes de {m.discardedCount}.
                </p>
              )}
            </>
          )}
        </Panel>

        <Panel
          wide
          title="Horas"
          help="Soma dos itens e das tarefas deles. Concluídos no período; restante, agora."
        >
          {hasHours ? (
            <dl className="horas">
              <div>
                <dt>Estimado dos concluídos</dt>
                <dd>{formatHours(hours.completedEstimated)}</dd>
              </div>
              <div>
                <dt>Realizado dos concluídos</dt>
                <dd>{formatHours(hours.completedWork)}</dd>
              </div>
              <div>
                <dt>Restante em andamento</dt>
                <dd>{formatHours(hours.remainingInProgress)}</dd>
              </div>
            </dl>
          ) : (
            <p className="painel-vazio">
              Sem horas para somar. Preencha a estimativa e o trabalho realizado nas tarefas.
            </p>
          )}
        </Panel>
      </div>
    </>
  );
}

/** Painel de métricas de fluxo do quadro. */
export function MetricsPage() {
  const boardId = useIdParam('boardId');
  const navigate = useNavigate();
  const board = useBoard(boardId);
  const projectId = board.data?.projectId;
  const project = useProject(projectId);
  const org = useOrg(project.data?.organizationId);
  const boards = useBoards(projectId);
  const members = useProjectMembers(projectId);
  const [query, setQuery] = useMetricsQuery();
  const metrics = useBoardMetrics(boardId, toSearch(query));
  const m = metrics.data;

  useEffect(() => {
    if (projectId) rememberBoard(projectId, boardId);
  }, [projectId, boardId]);

  const b = board.data;
  const missingPoint = b && (!b.commitmentColumnId || !b.deliveryColumnId);
  return (
    <Layout
      context={{ projectId, boardId }}
      crumbs={[
        {
          label: org.data?.name ?? '…',
          to: project.data ? `/o/${project.data.organizationId}` : undefined,
        },
        { label: project.data?.name ?? '…', to: projectId ? `/p/${projectId}` : undefined },
        { label: b?.name ?? '…', to: `/b/${boardId}` },
        { label: 'Métricas' },
      ]}
    >
      <section className="page page-larga metricas">
        <div className="board-toolbar">
          <h1>Métricas</h1>
          <nav className="visoes" aria-label="Visão">
            <Link to={`/b/${boardId}`}>
              <Icon name="board" small /> Quadro
            </Link>
            {projectId && (
              <Link to={`/p/${projectId}/itens?boardId=${boardId}`}>
                <Icon name="list" small /> Lista
              </Link>
            )}
            <span aria-current="page">
              <Icon name="chart" small /> Métricas
            </span>
          </nav>
        </div>
        {board.error ? (
          <ErrorBox error={board.error} onRetry={() => void board.refetch()} />
        ) : (
          <>
            <div className="metricas-filtros">
              <PeriodPicker query={query} onChange={setQuery} />
              <label className="filtro-select">
                <span className="visually-hidden">Quadro</span>
                <select
                  value={boardId}
                  onChange={(e) => {
                    const { laneId: _lane, ...rest } = query;
                    navigate(`/b/${e.target.value}/metricas?${toSearch(rest)}`);
                  }}
                >
                  {!boards.data?.some((x) => x.id === boardId) && (
                    <option value={boardId}>{b?.name ?? '…'}</option>
                  )}
                  {boards.data?.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                      {x.archived ? ' (arquivado)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="filtro-select">
                <span className="visually-hidden">Tipo</span>
                <select
                  value={query.type ?? ''}
                  onChange={(e) => setQuery({ type: e.target.value })}
                >
                  <option value="">Todos os tipos</option>
                  {WORK_ITEM_TYPES.filter((t) => t !== 'task').map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
              {b && b.swimlanes.length > 1 && (
                <label className="filtro-select">
                  <span className="visually-hidden">Raia</span>
                  <select
                    value={query.laneId ?? ''}
                    onChange={(e) => setQuery({ laneId: e.target.value })}
                  >
                    <option value="">Todas as raias</option>
                    {b.swimlanes.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="filtro-select">
                <span className="visually-hidden">Responsável</span>
                <select
                  value={query.assignee ?? ''}
                  onChange={(e) => setQuery({ assignee: e.target.value })}
                >
                  <option value="">Todos os responsáveis</option>
                  <option value="none">Sem responsável</option>
                  {members.data?.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              {m?.from && m.to && (
                <small className="muted">
                  Dados de {formatFullDay(m.from)} a {formatFullDay(m.to)}
                </small>
              )}
            </div>
            {missingPoint && (
              <p className="aviso">
                Este quadro está sem ponto de compromisso ou de entrega. Enquanto isso, vale o
                estado das colunas.{' '}
                {hasProjectRole(b.myRole, 'admin') && (
                  <Link to={`/b/${boardId}/configuracoes/geral`}>Definir os pontos</Link>
                )}
              </p>
            )}
            {m?.flowPointsChanged && (
              <p className="aviso">
                Os pontos de compromisso ou de entrega mudaram neste período. Os tempos usam a
                configuração atual.
              </p>
            )}
            {metrics.isPending && <Skeleton lines={8} />}
            {metrics.error && (
              <ErrorBox error={metrics.error} onRetry={() => void metrics.refetch()} />
            )}
            {m && !metrics.error && (
              <div className={metrics.isPlaceholderData ? 'atualizando' : undefined}>
                {m.from && projectId ? (
                  <Dashboard metrics={m} boardId={boardId} projectId={projectId} />
                ) : (
                  <EmptyState title="Sem dados neste período">
                    <p>O quadro ainda não existia nessas datas. Escolha um período mais recente.</p>
                  </EmptyState>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </Layout>
  );
}
