import {
  ATTACHMENT_MIME_TYPES,
  INLINE_IMAGE_TYPES,
  MAX_ATTACHMENT_BYTES,
  type Attachment,
} from '@foton/shared';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { api, fetchBlob, uploadFile } from '../../api/client';
import { useAttachments } from '../../api/queries';
import { useToast } from '../../components/Toast';
import { ErrorBox, Skeleton, errorMessage } from '../../components/ui';
import { useItemMutation } from './useItemMutation';

interface Props {
  itemId: string;
  boardId: string;
  canEdit: boolean;
  /** Pode remover anexos de outras pessoas (admin do projeto). */
  canModerate: boolean;
  myId: string | undefined;
}

const ALLOWED = new Set<string>(ATTACHMENT_MIME_TYPES);
const IMAGES = new Set<string>(INLINE_IMAGE_TYPES);

/** Alguns sistemas não informam o tipo de arquivos de texto; deduz pela extensão. */
const BY_EXTENSION: Record<string, string> = {
  md: 'text/markdown',
  txt: 'text/plain',
  log: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  xml: 'application/xml',
  zip: 'application/zip',
};

function withType(file: File): File {
  if (file.type) return file;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const type = BY_EXTENSION[ext];
  return type ? new File([file], file.name, { type }) : file;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

async function download(a: Attachment) {
  const blob = await fetchBlob(`/attachments/${a.id}/download`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = a.fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function Attachments({ itemId, boardId, canEdit, canModerate, myId }: Props) {
  const list = useAttachments(itemId);
  const { run } = useItemMutation(itemId, boardId);
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<string[]>([]);
  const [over, setOver] = useState(false);

  const send = async (files: FileList | File[]) => {
    for (const raw of Array.from(files)) {
      const file = withType(raw);
      if (file.size > MAX_ATTACHMENT_BYTES) {
        toast(`"${file.name}" passa do limite de 60 MB.`, 'error');
        continue;
      }
      if (!ALLOWED.has(file.type)) {
        toast(`"${file.name}": tipo de arquivo não permitido.`, 'error');
        continue;
      }
      setUploading((u) => [...u, file.name]);
      await run(() => uploadFile(`/items/${itemId}/attachments`, file), { board: true });
      setUploading((u) => {
        const i = u.indexOf(file.name);
        return i < 0 ? u : [...u.slice(0, i), ...u.slice(i + 1)];
      });
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (canEdit && e.dataTransfer.files.length > 0) void send(e.dataTransfer.files);
  };

  return (
    <section
      className={`detail-section dropzone${over ? ' is-over' : ''}`}
      aria-labelledby={`attachments-${itemId}`}
      onDragOver={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <header className="detail-section-header">
        <h3 id={`attachments-${itemId}`}>Anexos</h3>
        {canEdit && (
          <>
            <button
              type="button"
              className="button ghost small"
              onClick={() => input.current?.click()}
            >
              + Anexar
            </button>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              accept={ATTACHMENT_MIME_TYPES.join(',')}
              onChange={(e) => {
                if (e.target.files) void send(e.target.files);
                e.target.value = '';
              }}
            />
          </>
        )}
      </header>
      {list.isPending && <Skeleton lines={1} />}
      {list.error && <ErrorBox error={list.error} onRetry={() => void list.refetch()} />}
      <ul className="attachment-list">
        {(list.data ?? []).map((a) => (
          <li key={a.id}>
            {IMAGES.has(a.mimeType) ? (
              <Thumb attachment={a} />
            ) : (
              <span className="file-icon">📄</span>
            )}
            <button
              type="button"
              className="link-button attachment-name"
              title="Baixar"
              onClick={() => download(a).catch((err) => toast(errorMessage(err), 'error'))}
            >
              {a.fileName}
            </button>
            <span className="muted">
              {formatBytes(a.sizeBytes)} · {a.author.name}
            </span>
            {canEdit && (a.author.id === myId || canModerate) && (
              <button
                type="button"
                className="icon-button small danger"
                aria-label={`Remover anexo ${a.fileName}`}
                onClick={() =>
                  void run(() => api(`/attachments/${a.id}`, { method: 'DELETE' }), { board: true })
                }
              >
                ×
              </button>
            )}
          </li>
        ))}
        {uploading.map((name, i) => (
          <li key={`${name}-${i}`} className="is-uploading">
            <span className="file-icon">⏳</span>
            <span>{name}</span>
            <span className="muted">Enviando…</span>
          </li>
        ))}
      </ul>
      {canEdit ? (
        <p className="muted dropzone-hint">
          Arraste arquivos para cá (até 60 MB: imagens, PDF, texto, planilhas, documentos, zip).
        </p>
      ) : (
        !list.isPending && (list.data ?? []).length === 0 && <p className="muted">Sem anexos.</p>
      )}
    </section>
  );
}

/** Miniatura de imagem, carregada com o token (o arquivo não é público). */
function Thumb({ attachment }: { attachment: Attachment }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    fetchBlob(`/attachments/${attachment.id}/download?inline=1`)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.id]);
  return url ? (
    <img className="thumb" src={url} alt="" />
  ) : (
    <span className="thumb skeleton" aria-hidden="true" />
  );
}
