import type { Me } from '@foton/shared';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, uploadFile } from '../api/client';
import { useAuth, useMe } from '../auth/AuthContext';
import { savePreferences } from '../components/preferences';
import { useToast } from '../components/Toast';
import { Avatar, errorMessage } from '../components/ui';
import { salvarTema, temaSalvo, type Tema } from '../theme';
import { SettingsShell } from './SettingsShell';

function Profile() {
  const me = useMe();
  const { reloadMe } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(me.name);
  const file = useRef<HTMLInputElement>(null);

  const save = useMutation({
    mutationFn: () => api<Me>('/me', { method: 'PATCH', body: { name } }),
    onSuccess: async () => {
      await reloadMe();
      toast('Nome atualizado.', 'info');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const upload = useMutation({
    mutationFn: (f: File) => uploadFile<Me>('/me/avatar', f),
    onSuccess: () => reloadMe(),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const removeAvatar = useMutation({
    mutationFn: () => api('/me/avatar', { method: 'DELETE' }),
    onSuccess: () => reloadMe(),
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  return (
    <section className="panel">
      <h2>Perfil</h2>
      <div className="perfil-foto">
        <Avatar user={me} size={64} />
        <div className="botoes">
          <button
            type="button"
            className="button secondary"
            onClick={() => file.current?.click()}
            disabled={upload.isPending}
          >
            {me.avatarUrl ? 'Trocar foto' : 'Enviar foto'}
          </button>
          {me.avatarUrl && (
            <button type="button" className="button ghost" onClick={() => removeAvatar.mutate()}>
              Remover foto
            </button>
          )}
          <small className="muted">PNG, JPEG ou WebP, até 2 MB.</small>
        </div>
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload.mutate(f);
            e.target.value = '';
          }}
        />
      </div>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <label>
          Nome
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
        </label>
        <label>
          E-mail
          <input value={me.email} disabled />
        </label>
        <button
          className="button primary"
          disabled={save.isPending || !name.trim() || name === me.name}
        >
          Salvar
        </button>
      </form>
    </section>
  );
}

function Password() {
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const change = useMutation({
    mutationFn: () =>
      api('/me/password', {
        method: 'POST',
        body: { currentPassword: current, newPassword: next },
      }),
    onSuccess: () => {
      setCurrent('');
      setNext('');
      setConfirm('');
      toast('Senha alterada. As sessões em outros aparelhos foram encerradas.', 'info');
    },
  });
  const mismatch = confirm.length > 0 && confirm !== next;
  return (
    <section className="panel">
      <h2>Senha</h2>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!mismatch) change.mutate();
        }}
      >
        <label>
          Senha atual
          <input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
          />
        </label>
        <label>
          Nova senha
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            required
          />
        </label>
        <label>
          Repita a nova senha
          <input
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            aria-invalid={mismatch}
          />
        </label>
        <button
          className="button primary"
          disabled={change.isPending || mismatch || next.length < 8}
        >
          Trocar senha
        </button>
        {mismatch && <p className="form-error">As senhas não conferem.</p>}
        {change.error && <p className="form-error">{errorMessage(change.error)}</p>}
      </form>
    </section>
  );
}

function Appearance() {
  const [tema, setTema] = useState<Tema>(temaSalvo);
  return (
    <section className="panel">
      <h2>Aparência</h2>
      <fieldset className="opcoes">
        <legend>Tema</legend>
        {(['claro', 'escuro'] as const).map((t) => (
          <label key={t} className="opcao">
            <input
              type="radio"
              name="tema"
              checked={tema === t}
              onChange={() => {
                salvarTema(t);
                savePreferences({ theme: t });
                setTema(t);
              }}
            />
            {t === 'claro' ? 'Claro' : 'Escuro'}
          </label>
        ))}
      </fieldset>
      <p className="muted">O tema e o menu recolhido acompanham você em qualquer aparelho.</p>
    </section>
  );
}

export function AccountSettings() {
  return (
    <SettingsShell ctx={{}} title="Minha conta">
      <div className="config-pilha">
        <Profile />
        <Password />
        <Appearance />
      </div>
    </SettingsShell>
  );
}
