import {
  CARD_COLORS,
  CARD_COLOR_LABELS,
  CARD_FIELDS,
  CARD_FIELD_LABELS,
  RULE_FIELDS,
  RULE_FIELD_LABELS,
  RULE_OPERATORS,
  RULE_OPERATOR_LABELS,
  WORK_ITEM_TYPES,
  cardColorFor,
  cardFieldsOf,
  type Board,
  type BoardSettings,
  type CardColor,
  type CardRule,
  type RuleCondition,
  type RuleField,
  type RuleOperator,
} from '@foton/shared';
import { useMutation } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../api/client';
import { TYPE_LABELS } from '../board/model';
import { useToast } from '../components/Toast';
import { errorMessage } from '../components/ui';
import { swap } from './labels';
import { useRefreshBoard } from './useInvalidate';

const NO_VALUE: RuleOperator[] = ['empty', 'notEmpty'];

function ColorSelect({
  value,
  onChange,
  label,
}: {
  value: CardColor;
  onChange: (c: CardColor) => void;
  label: string;
}) {
  return (
    <span className="cor-escolha">
      <span className={`amostra cor-${value}`} aria-hidden="true" />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as CardColor)}
      >
        {CARD_COLORS.map((c) => (
          <option key={c} value={c}>
            {CARD_COLOR_LABELS[c]}
          </option>
        ))}
      </select>
    </span>
  );
}

function ValueInput({ c, onChange }: { c: RuleCondition; onChange: (v: string) => void }) {
  if (NO_VALUE.includes(c.op)) return null;
  if (c.field === 'type') {
    return (
      <select aria-label="Valor" value={c.value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Escolha…</option>
        {WORK_ITEM_TYPES.map((t) => (
          <option key={t} value={t}>
            {TYPE_LABELS[t]}
          </option>
        ))}
      </select>
    );
  }
  if (c.field === 'blocked') {
    return (
      <select aria-label="Valor" value={c.value} onChange={(e) => onChange(e.target.value)}>
        <option value="sim">Sim</option>
        <option value="não">Não</option>
      </select>
    );
  }
  const numeric = c.field === 'priority' || c.field === 'estimate' || c.field === 'staleDays';
  return (
    <input
      aria-label="Valor"
      inputMode={numeric ? 'decimal' : undefined}
      value={c.value}
      maxLength={120}
      placeholder={c.field === 'assignee' ? 'Nome da pessoa' : numeric ? 'Número' : 'Texto'}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function RuleEditor({
  rule,
  matches,
  onChange,
  onRemove,
  onMove,
  first,
  last,
}: {
  rule: CardRule;
  matches: number;
  onChange: (r: CardRule) => void;
  onRemove: () => void;
  onMove: (delta: -1 | 1) => void;
  first: boolean;
  last: boolean;
}) {
  const setCond = (i: number, patch: Partial<RuleCondition>) =>
    onChange({
      ...rule,
      conditions: rule.conditions.map((c, k) => (k === i ? { ...c, ...patch } : c)),
    });
  return (
    <li className={`regra${rule.enabled ? '' : ' desligada'}`}>
      <div className="linha">
        <label className="check" title="Ativa">
          <input
            type="checkbox"
            checked={rule.enabled}
            onChange={(e) => onChange({ ...rule, enabled: e.target.checked })}
          />
          <span className="visually-hidden">Regra ativa</span>
        </label>
        <input
          className="regra-nome"
          aria-label="Nome da regra"
          value={rule.name}
          maxLength={80}
          onChange={(e) => onChange({ ...rule, name: e.target.value })}
        />
        <ColorSelect
          value={rule.color}
          label="Cor da regra"
          onChange={(color) => onChange({ ...rule, color })}
        />
        <span className="muted">
          {matches} {matches === 1 ? 'cartão' : 'cartões'} agora
        </span>
        <button
          type="button"
          className="icon-button"
          aria-label="Subir a regra"
          disabled={first}
          onClick={() => onMove(-1)}
        >
          ↑
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Descer a regra"
          disabled={last}
          onClick={() => onMove(1)}
        >
          ↓
        </button>
        <button type="button" className="button ghost danger" onClick={onRemove}>
          Remover
        </button>
      </div>
      <ul className="condicoes">
        {rule.conditions.map((c, i) => (
          <li key={i}>
            <span className="muted">{i === 0 ? 'Quando' : 'e'}</span>
            <select
              aria-label="Campo"
              value={c.field}
              onChange={(e) => {
                const field = e.target.value as RuleField;
                setCond(i, { field, value: field === 'blocked' ? 'sim' : '' });
              }}
            >
              {RULE_FIELDS.map((f) => (
                <option key={f} value={f}>
                  {RULE_FIELD_LABELS[f]}
                </option>
              ))}
            </select>
            <select
              aria-label="Operador"
              value={c.op}
              onChange={(e) => setCond(i, { op: e.target.value as RuleOperator })}
            >
              {RULE_OPERATORS.map((o) => (
                <option key={o} value={o}>
                  {RULE_OPERATOR_LABELS[o]}
                </option>
              ))}
            </select>
            <ValueInput c={c} onChange={(value) => setCond(i, { value })} />
            {rule.conditions.length > 1 && (
              <button
                type="button"
                className="icon-button"
                aria-label="Remover condição"
                onClick={() =>
                  onChange({ ...rule, conditions: rule.conditions.filter((_, k) => k !== i) })
                }
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      {rule.conditions.length < 10 && (
        <button
          type="button"
          className="button ghost"
          onClick={() =>
            onChange({
              ...rule,
              conditions: [...rule.conditions, { field: 'tag', op: 'eq', value: '' }],
            })
          }
        >
          + Condição
        </button>
      )}
    </li>
  );
}

export function CardsTab({ board }: { board: Board }) {
  const toast = useToast();
  const refresh = useRefreshBoard(board.id, board.projectId);
  const [settings, setSettings] = useState<BoardSettings>(board.settings);
  const [newTag, setNewTag] = useState('');
  const fields = cardFieldsOf(settings);
  const rules = settings.card.rules;
  const setCard = (patch: Partial<BoardSettings['card']>) =>
    setSettings((s) => ({ ...s, card: { ...s.card, ...patch } }));
  const dirty = JSON.stringify(settings) !== JSON.stringify(board.settings);

  const knownTags = useMemo(
    () =>
      [...new Set(board.items.flatMap((i) => i.tags))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [board.items],
  );
  const matchCount = (rule: CardRule) =>
    rule.enabled ? board.items.filter((i) => cardColorFor(i, [rule]) !== null).length : 0;

  const save = useMutation({
    mutationFn: () => api(`/boards/${board.id}`, { method: 'PATCH', body: { settings } }),
    onSuccess: async () => {
      await refresh();
      toast('Configuração dos cartões salva.', 'info');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const incomplete = rules.some(
    (r) => !r.name.trim() || r.conditions.some((c) => !NO_VALUE.includes(c.op) && !c.value.trim()),
  );

  return (
    <div className="config-pilha">
      <section className="panel">
        <h2>Campos no cartão</h2>
        <p className="muted">
          Escolha o que aparece no cartão. Título, chave e tipo sempre aparecem.
        </p>
        <div className="opcoes grade">
          {CARD_FIELDS.map((f) => (
            <label key={f} className="opcao">
              <input
                type="checkbox"
                checked={fields[f]}
                onChange={(e) =>
                  setCard({ fields: { ...settings.card.fields, [f]: e.target.checked } })
                }
              />
              {CARD_FIELD_LABELS[f]}
            </label>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>Regras de estilo</h2>
        <p className="muted">
          Pinte cartões que atendem a todas as condições de uma regra. Vale a primeira regra ativa
          que casar, de cima para baixo.
        </p>
        <ol className="regras">
          {rules.map((r, i) => (
            <RuleEditor
              key={r.id}
              rule={r}
              matches={matchCount(r)}
              first={i === 0}
              last={i === rules.length - 1}
              onChange={(next) => setCard({ rules: rules.map((x) => (x.id === r.id ? next : x)) })}
              onRemove={() => setCard({ rules: rules.filter((x) => x.id !== r.id) })}
              onMove={(delta) => {
                const order = swap(
                  rules.map((x) => x.id),
                  i,
                  delta,
                );
                setCard({ rules: order.map((id) => rules.find((x) => x.id === id)!) });
              }}
            />
          ))}
        </ol>
        {rules.length < 30 && (
          <button
            type="button"
            className="button secondary"
            onClick={() =>
              setCard({
                rules: [
                  ...rules,
                  {
                    id: crypto.randomUUID(),
                    name: 'Nova regra',
                    color: 'amber',
                    enabled: true,
                    conditions: [{ field: 'type', op: 'eq', value: 'bug' }],
                  },
                ],
              })
            }
          >
            + Regra
          </button>
        )}
      </section>

      <section className="panel">
        <h2>Cores das tags</h2>
        <ul className="config-lista">
          {Object.entries(settings.card.tagColors).map(([tag, color]) => (
            <li key={tag}>
              <div className="linha">
                <span className={`tag cor-${color}`}>{tag}</span>
                <span className="espaco" />
                <ColorSelect
                  value={color}
                  label={`Cor da tag ${tag}`}
                  onChange={(c) => setCard({ tagColors: { ...settings.card.tagColors, [tag]: c } })}
                />
                <button
                  type="button"
                  className="button ghost danger"
                  onClick={() => {
                    const next = { ...settings.card.tagColors };
                    delete next[tag];
                    setCard({ tagColors: next });
                  }}
                >
                  Remover
                </button>
              </div>
            </li>
          ))}
        </ul>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            const tag = newTag.trim();
            if (tag) setCard({ tagColors: { ...settings.card.tagColors, [tag]: 'blue' } });
            setNewTag('');
          }}
        >
          <label>
            Tag
            <input
              list="tags-do-quadro"
              value={newTag}
              maxLength={40}
              onChange={(e) => setNewTag(e.target.value)}
            />
            <datalist id="tags-do-quadro">
              {knownTags
                .filter((t) => !(t in settings.card.tagColors))
                .map((t) => (
                  <option key={t} value={t} />
                ))}
            </datalist>
          </label>
          <button className="button secondary" disabled={!newTag.trim()}>
            Dar cor
          </button>
        </form>
      </section>

      <div className="barra-salvar">
        {incomplete && (
          <span className="form-error">Preencha o nome e os valores de todas as regras.</span>
        )}
        <button
          type="button"
          className="button ghost"
          disabled={!dirty}
          onClick={() => setSettings(board.settings)}
        >
          Descartar mudanças
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!dirty || incomplete || save.isPending}
          onClick={() => save.mutate()}
        >
          Salvar cartões
        </button>
      </div>
    </div>
  );
}
