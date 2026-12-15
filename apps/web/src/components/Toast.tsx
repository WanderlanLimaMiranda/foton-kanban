import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

type Kind = 'info' | 'error' | 'warning';
interface Action {
  label: string;
  onClick: () => void | Promise<void>;
}
interface Toast {
  id: number;
  kind: Kind;
  message: string;
  action?: Action;
}

type Push = (message: string, kind?: Kind, action?: Action, duration?: number) => void;
const ToastContext = createContext<Push>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback<Push>(
    (message, kind = 'info', action, duration = action ? 8000 : 6000) => {
      const id = Date.now() + Math.random();
      // O mesmo aviso repetido substitui o anterior em vez de empilhar.
      setToasts((t) => [
        ...t.filter((x) => action || x.action || x.message !== message).slice(-3),
        { id, kind, message, action },
      ]);
      setTimeout(() => dismiss(id), duration);
    },
    [dismiss],
  );
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <span>{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="button ghost toast-action"
                onClick={() => {
                  dismiss(t.id);
                  void t.action!.onClick();
                }}
              >
                {t.action.label}
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              aria-label="Fechar aviso"
              onClick={() => dismiss(t.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
