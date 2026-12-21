import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, request } from './api';
import type { Login, RequestApi, Role } from './api';

export const homeFor = (role: Role) => role === 'HR_ADMIN' ? '/portal/hr/employees' : '/portal/self/attendance';
type Session = Login & { deadline: number };
const Context = createContext<{
  session: Session | null; api: RequestApi; notice: string;
  signIn: (email: string, password: string) => Promise<Role>;
  signOut: () => Promise<void>; clear: (notice?: string) => void;
} | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState('');
  const clear = useCallback((message = '') => { setSession(null); setNotice(message); }, []);
  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(() => clear('Sesi sudah berakhir. Silakan masuk lagi.'), Math.max(0, session.deadline - Date.now()));
    return () => window.clearTimeout(timer);
  }, [session, clear]);

  const api: RequestApi = useCallback(async <T,>(path: string, options?: Parameters<RequestApi>[1]) => {
    if (!session) throw new ApiError(401, 'UNAUTHENTICATED', '');
    try {
      return await request<T>(path, options, session.accessToken);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        if (!options?.signal?.aborted) setSession((current) => current === session ? null : current);
      }
      throw error;
    }
  }, [session]);

  async function signIn(email: string, password: string) {
    const response = await request<Login>('/auth/login', { method: 'POST', body: { email, password } });
    setSession({ ...response, deadline: Date.now() + response.expiresIn * 1000 });
    setNotice('');
    return response.user.role;
  }

  async function signOut() {
    try { await api('/auth/logout', { method: 'POST' }); }
    catch { clear('Keluar dari portal. Server belum mengonfirmasi pencabutan sesi.'); return; }
    clear();
  }

  return <Context.Provider value={{ session, api, notice, signIn, signOut, clear }}>{children}</Context.Provider>;
}

export function useSession() {
  const context = useContext(Context);
  if (!context) throw new Error('SessionProvider is required');
  return context;
}
