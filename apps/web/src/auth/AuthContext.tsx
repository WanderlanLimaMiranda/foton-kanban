import type { LoginInput, Me, RegisterInput } from '@foton/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, refreshSession, setAccessToken, setSessionExpiredHandler } from '../api/client';

type State = { status: 'loading' } | { status: 'anonymous' } | { status: 'authenticated'; me: Me };

interface AuthValue {
  state: State;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  reloadMe: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const queryClient = useQueryClient();

  const reloadMe = useCallback(async () => {
    const me = await api<Me>('/auth/me');
    setState({ status: 'authenticated', me });
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      setAccessToken(null);
      queryClient.clear();
      setState({ status: 'anonymous' });
    });
    // Ao abrir a aplicação, tenta retomar a sessão pelo cookie de refresh.
    void (async () => {
      if (await refreshSession()) {
        await reloadMe().catch(() => setState({ status: 'anonymous' }));
      } else {
        setState({ status: 'anonymous' });
      }
    })();
  }, [queryClient, reloadMe]);

  const value = useMemo<AuthValue>(
    () => ({
      state,
      reloadMe,
      login: async (input) => {
        const res = await api<{ accessToken: string }>('/auth/login', {
          method: 'POST',
          body: input,
        });
        setAccessToken(res.accessToken);
        await reloadMe();
      },
      register: async (input) => {
        const res = await api<{ accessToken: string }>('/auth/register', {
          method: 'POST',
          body: input,
        });
        setAccessToken(res.accessToken);
        await reloadMe();
      },
      logout: async () => {
        await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
        setAccessToken(null);
        queryClient.clear();
        setState({ status: 'anonymous' });
      },
    }),
    [state, reloadMe, queryClient],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fora do AuthProvider');
  return ctx;
}

export function useMe(): Me {
  const { state } = useAuth();
  if (state.status !== 'authenticated') throw new Error('useMe exige sessão');
  return state.me;
}
