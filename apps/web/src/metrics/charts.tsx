import type { BoardMetrics } from '@foton/shared';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  axisTicks,
  columnColor,
  columnLabel,
  formatCount,
  formatDay,
  formatDays,
  formatFullDay,
  formatInstant,
  formatNumber,
} from './format';

const HEIGHT = 260;
const PAD = { top: 22, right: 12, bottom: 26, left: 36 };
/** Margem dos rótulos de mediana e 85% no gráfico de entregas. */
const LABELS = 72;
const PLOT_HEIGHT = HEIGHT - PAD.top - PAD.bottom;

/** Largura do elemento, para o gráfico ocupar o cartão sem distorcer o texto. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Moldura: área do gráfico, eixo vertical com grade e o balão da posição ativa. */
function Plot({
  label,
  max,
  unit,
  count,
  active,
  onActive,
  onActivate,
  tooltip,
  tooltipX,
  right = PAD.right,
  children,
}: {
  label: string;
  max: number;
  /** Margem direita, para rótulos fora da área dos dados. */
  right?: number;
  unit?: string;
  /** Quantas posições a navegação por teclado percorre. */
  count: number;
  active: number | null;
  onActive: (index: number | null) => void;
  onActivate?: (index: number) => void;
  tooltip: ReactNode;
  tooltipX: (width: number) => number;
  children: (width: number, y: (value: number) => number) => ReactNode;
}) {
  const [ref, width] = useWidth();
  const ticks = axisTicks(max);
  const top = ticks[ticks.length - 1]!;
  const y = (value: number) => PAD.top + PLOT_HEIGHT * (1 - value / top);
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (step) {
      e.preventDefault();
      const from = active ?? (step > 0 ? -1 : count);
      onActive(Math.min(count - 1, Math.max(0, from + step)));
    } else if (e.key === 'Enter' && active !== null) onActivate?.(active);
    else if (e.key === 'Escape') onActive(null);
  };
  const x = width > 0 && active !== null ? tooltipX(width) : 0;
  return (
    <div className="grafico" ref={ref} onPointerLeave={() => onActive(null)}>
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="group"
          aria-label={`${label}. Use as setas para percorrer os valores.`}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onBlur={() => onActive(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                className={t === 0 ? 'grafico-base' : 'grafico-grade'}
                x1={PAD.left}
                x2={width - right}
                y1={y(t)}
                y2={y(t)}
              />
              <text className="grafico-texto" x={PAD.left - 8} y={y(t) + 4} textAnchor="end">
                {formatNumber(t)}
              </text>
            </g>
          ))}
          {unit && (
            <text className="grafico-texto" x={0} y={11}>
              {unit}
            </text>
          )}
          {children(width, y)}
        </svg>
      )}
      {active !== null && width > 0 && (
        <div
          className="grafico-balao"
          role="status"
          style={x > width / 2 ? { right: width - x + 12 } : { left: x + 12 }}
        >
          {tooltip}
        </div>
      )}
    </div>
  );
}

const plotWidth = (width: number, right = PAD.right) => Math.max(0, width - PAD.left - right);

/** Rótulos do eixo de datas, em intervalos iguais contados a partir do mais recente. */
function DateTicks({
  dates,
  x,
  centered = false,
}: {
  dates: string[];
  x: (index: number) => number;
  /** Marcas no meio de uma faixa: o rótulo da ponta cabe centralizado. */
  centered?: boolean;
}) {
  const last = dates.length - 1;
  const gap = last > 0 ? (x(last) - x(0)) / last : 0;
  const step = gap > 0 ? Math.max(1, Math.ceil(60 / gap)) : 1;
  return dates.map((date, i) =>
    (last - i) % step === 0 ? (
      <text
        key={date}
        className="grafico-texto"
        x={x(i)}
        y={HEIGHT - 6}
        textAnchor={
          centered || last === 0 ? 'middle' : i === last ? 'end' : i === 0 ? 'start' : 'middle'
        }
      >
        {formatDay(date)}
      </text>
    ) : null,
  );
}

/** Itens por coluna, dia a dia. Entregues embaixo e opções em cima, como no fluxo. */
export function FlowChart({ metrics }: { metrics: BoardMetrics }) {
  const [active, setActive] = useState<number | null>(null);
  const { flow, columns } = metrics;
  const order = columns.map((_, i) => i).reverse();
  const totals = flow.map((d) => d.counts.reduce((a, b) => a + b, 0));
  // Soma acumulada de baixo para cima: limites[k] é o topo da k-ésima faixa.
  const bounds = flow.map((d) => {
    let sum = 0;
    return order.map((c) => (sum += d.counts[c]!));
  });
  const x = (width: number) => (i: number) =>
    PAD.left + (plotWidth(width) * i) / Math.max(1, flow.length - 1);
  const committedBands = columns.filter((c) => c.zone !== 'upstream').length;
  const day = active === null ? undefined : flow[active];

  return (
    <>
      <Plot
        label="Fluxo cumulativo: itens por coluna em cada dia"
        unit="Itens"
        max={Math.max(...totals)}
        count={flow.length}
        active={active}
        onActive={setActive}
        tooltipX={(w) => x(w)(active ?? 0)}
        tooltip={
          day && (
            <>
              <p>{formatFullDay(day.date)}</p>
              <ul>
                {columns.map((c, i) => (
                  <li key={c.id}>
                    <i style={{ background: columnColor(columns, c) }} />
                    <strong>{day.counts[i]}</strong> {columnLabel(c)}
                  </li>
                ))}
              </ul>
            </>
          )
        }
      >
        {(width, y) => {
          const px = x(width);
          const line = (top: (i: number) => number) =>
            flow.map((_, i) => `${px(i)},${y(top(i))}`).join(' L');
          return (
            <>
              {order.map((c, k) => {
                const upper = flow.map((_, i) => `${px(i)},${y(bounds[i]![k]!)}`);
                const lower = flow
                  .map((_, i) => `${px(i)},${y(k ? bounds[i]![k - 1]! : 0)}`)
                  .reverse();
                return (
                  <path
                    key={columns[c]!.id}
                    d={`M${[...upper, ...lower].join(' L')}Z`}
                    fill={columnColor(columns, columns[c]!)}
                    className="grafico-faixa"
                    // Em períodos longos o contorno cobriria as faixas finas.
                    strokeWidth={flow.length > 45 ? 0 : 1.5}
                  />
                );
              })}
              {committedBands > 0 && committedBands < columns.length && (
                <path
                  className="grafico-compromisso"
                  d={`M${line((i) => bounds[i]![committedBands - 1]!)}`}
                />
              )}
              {active !== null && (
                <line
                  className="grafico-cursor"
                  x1={px(active)}
                  x2={px(active)}
                  y1={PAD.top}
                  y2={PAD.top + PLOT_HEIGHT}
                />
              )}
              <DateTicks dates={flow.map((d) => d.date)} x={px} />
              <rect
                x={PAD.left}
                y={PAD.top}
                width={plotWidth(width)}
                height={PLOT_HEIGHT}
                fill="transparent"
                onPointerMove={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  const ratio = box.width ? (e.clientX - box.left) / box.width : 0;
                  setActive(
                    Math.min(
                      flow.length - 1,
                      Math.max(0, Math.round(ratio * Math.max(1, flow.length - 1))),
                    ),
                  );
                }}
              />
            </>
          );
        }}
      </Plot>
      <ul className="grafico-legenda">
        {columns.map((c) => (
          <li key={c.id}>
            <i style={{ background: columnColor(columns, c) }} /> {columnLabel(c)}
          </li>
        ))}
        {committedBands > 0 && committedBands < columns.length && (
          <li>
            <i className="traco" /> Compromisso (acima da linha, opções)
          </li>
        )}
      </ul>
    </>
  );
}

/** Cada item entregue: quando saiu e quanto tempo levou desde o compromisso. */
export function DeliveryChart({ metrics, boardId }: { metrics: BoardMetrics; boardId: string }) {
  const navigate = useNavigate();
  const [active, setActive] = useState<number | null>(null);
  const { deliveries, leadTime, flow } = metrics;
  const start = Date.parse(`${flow[0]!.date}T00:00:00-03:00`);
  const end = Date.parse(`${flow[flow.length - 1]!.date}T00:00:00-03:00`) + 86_400_000;
  const x = (width: number) => (iso: string) =>
    PAD.left + (plotWidth(width, LABELS) * (Date.parse(iso) - start)) / (end - start);
  const item = active === null ? undefined : deliveries[active];
  const open = (i: number) => navigate(`/b/${boardId}?item=${deliveries[i]!.id}`);
  const lines = [
    { label: 'Mediana', value: leadTime.median! },
    { label: '85%', value: leadTime.p85! },
  ];

  return (
    <Plot
      label="Tempo de entrega de cada item"
      unit="Dias"
      right={LABELS}
      max={Math.max(...deliveries.map((d) => d.days))}
      count={deliveries.length}
      active={active}
      onActive={setActive}
      onActivate={open}
      tooltipX={(w) => (item ? x(w)(item.deliveredAt) : 0)}
      tooltip={
        item && (
          <>
            <p>
              <strong>{formatDays(item.days)}</strong>
            </p>
            <p>
              {item.key} · {item.title}
            </p>
            <p>Entregue em {formatInstant(item.deliveredAt)}</p>
          </>
        )
      }
    >
      {(width, y) => {
        const px = x(width);
        const step = plotWidth(width, LABELS) / flow.length;
        const [median, p85] = lines.map((l) => y(l.value)) as [number, number];
        // Linhas muito próximas: afasta os rótulos, um para cima e outro para baixo.
        const push = Math.max(0, 28 - (median - p85)) / 2;
        return (
          <>
            {lines.map((l, i) => (
              <g key={l.label}>
                <line
                  className="grafico-referencia"
                  x1={PAD.left}
                  x2={width - LABELS}
                  y1={y(l.value)}
                  y2={y(l.value)}
                />
                <text
                  className="grafico-rotulo"
                  x={width - LABELS + 6}
                  y={y(l.value) - 2 + (i === 0 ? push : -push)}
                >
                  {l.label}
                  <tspan x={width - LABELS + 6} dy="12">
                    {formatDays(l.value)}
                  </tspan>
                </text>
              </g>
            ))}
            {deliveries.map((d, i) => (
              <circle
                key={d.id}
                className={`grafico-ponto${i === active ? ' ativo' : ''}`}
                cx={px(d.deliveredAt)}
                cy={y(d.days)}
                r={i === active ? 6 : 4.5}
              />
            ))}
            <DateTicks
              dates={flow.map((d) => d.date)}
              x={(i) => PAD.left + step * (i + 0.5)}
              centered
            />
            <rect
              x={PAD.left}
              y={0}
              width={plotWidth(width, LABELS)}
              height={PAD.top + PLOT_HEIGHT}
              fill="transparent"
              style={{ cursor: active === null ? undefined : 'pointer' }}
              onPointerMove={(e) => {
                const svg = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
                const at = { x: e.clientX - svg.left, y: e.clientY - svg.top };
                let best: number | null = null;
                let distance = 24;
                deliveries.forEach((d, i) => {
                  const gap = Math.hypot(px(d.deliveredAt) - at.x, y(d.days) - at.y);
                  if (gap < distance) {
                    distance = gap;
                    best = i;
                  }
                });
                setActive(best);
              }}
              onClick={() => active !== null && open(active)}
            />
          </>
        );
      }}
    </Plot>
  );
}

/** Itens concluídos em cada semana do período. */
export function ThroughputChart({ metrics }: { metrics: BoardMetrics }) {
  const [active, setActive] = useState<number | null>(null);
  const { weeks } = metrics;
  const center = (width: number) => (i: number) =>
    PAD.left + (plotWidth(width) / weeks.length) * (i + 0.5);
  const week = active === null ? undefined : weeks[active];
  return (
    <Plot
      label="Itens concluídos por semana"
      unit="Itens"
      max={Math.max(...weeks.map((w) => w.count))}
      count={weeks.length}
      active={active}
      onActive={setActive}
      tooltipX={(w) => center(w)(active ?? 0)}
      tooltip={
        week && (
          <>
            <p>
              <strong>{formatCount(week.count, 'concluído', 'concluídos')}</strong>
            </p>
            <p>
              {formatDay(week.start)} a {formatDay(week.end)}
            </p>
          </>
        )
      }
    >
      {(width, y) => {
        const px = center(width);
        const band = plotWidth(width) / weeks.length;
        const bar = Math.min(24, Math.max(2, band - 4));
        return (
          <>
            {weeks.map((w, i) => {
              const left = px(i) - bar / 2;
              const height = y(0) - y(w.count);
              const r = Math.min(4, height, bar / 2);
              return (
                <g key={w.start} onPointerEnter={() => setActive(i)}>
                  <rect
                    x={PAD.left + band * i}
                    y={PAD.top}
                    width={band}
                    height={PLOT_HEIGHT}
                    fill="transparent"
                  />
                  {w.count > 0 && (
                    <path
                      className={`grafico-barra${i === active ? ' ativo' : ''}`}
                      d={`M${left},${y(0)} v${-(height - r)} q0,${-r} ${r},${-r} h${bar - 2 * r} q${r},0 ${r},${r} v${height - r} Z`}
                    />
                  )}
                  {w.count > 0 && weeks.length <= 14 && (
                    <text
                      className="grafico-rotulo"
                      x={px(i)}
                      y={y(w.count) - 5}
                      textAnchor="middle"
                    >
                      {w.count}
                    </text>
                  )}
                </g>
              );
            })}
            <DateTicks dates={weeks.map((w) => w.start)} x={px} centered />
          </>
        );
      }}
    </Plot>
  );
}

/** Quanto cada coluna ocupa do próprio limite, em média. Sem limite, só a média. */
export function WipChart({ metrics }: { metrics: BoardMetrics }) {
  return (
    <ul className="wip-linhas">
      {metrics.columns
        .filter((c) => c.zone !== 'delivered')
        .map((c) => {
          const average = c.average ?? 0;
          return (
            <li key={c.id} title={`Máximo no período: ${c.max ?? 0}`}>
              <span className="wip-nome">{columnLabel(c)}</span>
              {c.wipLimit !== null ? (
                <span className="wip-trilho" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, (average / c.wipLimit) * 100)}%` }} />
                </span>
              ) : (
                <span />
              )}
              <span className="wip-valor">
                <strong>{formatNumber(average)}</strong>
                <small>{c.wipLimit !== null ? `de ${c.wipLimit}` : 'sem limite'}</small>
              </span>
            </li>
          );
        })}
    </ul>
  );
}
