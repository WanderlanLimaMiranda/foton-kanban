import type { Comment, ProjectMember, UserSummary } from '@foton/shared';
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { api } from '../../api/client';
import { useComments } from '../../api/queries';
import { Avatar, ErrorBox, Skeleton } from '../../components/ui';
import { useItemMutation } from './useItemMutation';

interface Props {
  itemId: string;
  boardId: string;
  canEdit: boolean;
  members: ProjectMember[];
}

export const relativeTime = (iso: string) => {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
  if (diff < 60) return 'agora';
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (diff < 86_400) return rtf.format(-Math.round(diff / 3600), 'hour');
  if (diff < 86_400 * 30) return rtf.format(-Math.round(diff / 86_400), 'day');
  return new Date(iso).toLocaleDateString('pt-BR');
};

/** Trecho "@nome" sendo digitado logo antes do cursor. */
const MENTION_TRIGGER = /(^|\s)@([\p{L}\p{N}._-]*)$/u;

export function Comments({ itemId, boardId, canEdit, members }: Props) {
  const comments = useComments(itemId);
  const { run, busy } = useItemMutation(itemId, boardId);
  const [body, setBody] = useState('');
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const textarea = useRef<HTMLTextAreaElement>(null);

  const suggestions = useMemo(() => {
    if (query === null) return [];
    const q = query.toLocaleLowerCase('pt-BR');
    return members
      .filter(
        (m) =>
          m.name
            .toLocaleLowerCase('pt-BR')
            .split(/\s+/)
            .some((part) => part.startsWith(q)) || m.email.toLowerCase().startsWith(q),
      )
      .slice(0, 6);
  }, [members, query]);

  const updateQuery = (value: string, caret: number) => {
    const match = MENTION_TRIGGER.exec(value.slice(0, caret));
    setQuery(match ? match[2]! : null);
    setActive(0);
  };

  const pick = (member: ProjectMember) => {
    const el = textarea.current;
    if (!el) return;
    const caret = el.selectionStart;
    const before = body
      .slice(0, caret)
      .replace(MENTION_TRIGGER, (_m, space: string) => `${space}@${member.name} `);
    const next = before + body.slice(caret);
    setBody(next);
    setQuery(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(before.length, before.length);
    });
  };

  const submit = async () => {
    const text = body.trim();
    if (!text) return;
    // Menciona quem continua citado no texto final.
    const mentions = members.filter((m) => text.includes(`@${m.name}`)).map((m) => m.id);
    const created = await run(
      () => api(`/items/${itemId}/comments`, { method: 'POST', body: { body: text, mentions } }),
      { board: true },
    );
    if (created) setBody('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestions.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActive((a) => (a + step + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(suggestions[active]!);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setQuery(null);
        return;
      }
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <div className="comments">
      {comments.isPending && <Skeleton lines={2} />}
      {comments.error && (
        <ErrorBox error={comments.error} onRetry={() => void comments.refetch()} />
      )}
      {comments.data?.length === 0 && <p className="muted">Nenhum comentário ainda.</p>}
      <ol className="comment-list">
        {(comments.data ?? []).map((c) => (
          <li key={c.id} className="comment">
            <Avatar user={c.author} size={28} />
            <div>
              <p className="comment-meta">
                <strong>{c.author.name}</strong>{' '}
                <time dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString('pt-BR')}>
                  {relativeTime(c.createdAt)}
                </time>
              </p>
              <p className="comment-body">{highlightMentions(c)}</p>
            </div>
          </li>
        ))}
      </ol>
      {canEdit && (
        <div className="comment-form">
          <div className="mention-wrap">
            <textarea
              ref={textarea}
              rows={3}
              value={body}
              maxLength={20_000}
              placeholder="Escreva um comentário. Use @ para mencionar alguém da equipe."
              aria-label="Novo comentário"
              aria-autocomplete="list"
              aria-expanded={suggestions.length > 0}
              aria-controls={`mentions-${itemId}`}
              onChange={(e) => {
                setBody(e.target.value);
                updateQuery(e.target.value, e.target.selectionStart);
              }}
              onKeyDown={onKeyDown}
              onBlur={() => setTimeout(() => setQuery(null), 150)}
            />
            {suggestions.length > 0 && (
              <ul className="mention-list" role="listbox" id={`mentions-${itemId}`}>
                {suggestions.map((m, i) => (
                  <li
                    key={m.id}
                    role="option"
                    aria-selected={i === active}
                    className={i === active ? 'is-active' : undefined}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pick(m);
                    }}
                  >
                    <Avatar user={m} size={20} /> {m.name}
                    <span className="muted">{m.email}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="comment-actions">
            <span className="muted">Ctrl+Enter envia</span>
            <button
              type="button"
              className="button primary small"
              disabled={busy || !body.trim()}
              onClick={() => void submit()}
            >
              Comentar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Destaca as menções gravadas no comentário; o resto é texto simples. */
function highlightMentions(comment: Comment): ReactNode {
  const names = comment.mentions
    .map((m: UserSummary) => m.name)
    .sort((a, b) => b.length - a.length);
  if (names.length === 0) return comment.body;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = comment.body.split(new RegExp(`(@(?:${escaped.join('|')}))`, 'g'));
  return parts.map((part, i) =>
    part.startsWith('@') && names.includes(part.slice(1)) ? (
      <mark key={i} className="mention">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}
