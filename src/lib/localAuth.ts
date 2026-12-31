import { AppDataState } from '../types/fertilizer';

export interface LocalAccountUser {
  id: string;
  nama: string;
  email: string;
  role: 'admin' | 'petugas';
  createdAt: string;
}

export interface AuthStatusResponse {
  hasAccounts: boolean;
  databaseConnected: boolean;
  hasSavedData: boolean;
}

export interface LocalAuthResult {
  token: string;
  user: LocalAccountUser;
  hasSavedData: boolean;
  initialNamaKios?: string | null;
}

// Session token lives strictly in JS memory (never persisted to localStorage/sessionStorage).
let activeLocalToken: string | null = null;

export function setLocalSessionToken(token: string | null): void {
  activeLocalToken = token;
}

export function getLocalSessionToken(): string | null {
  return activeLocalToken;
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const res = await fetch('/api/auth/status');
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(String(data.error || 'Gagal memeriksa status akun dan database.'));
  }
  return {
    hasAccounts: Boolean(data.hasAccounts),
    databaseConnected: Boolean(data.databaseConnected),
    hasSavedData: Boolean(data.hasSavedData),
  };
}

export async function registerLocalAccount(input: {
  nama: string;
  email: string;
  password: string;
  namaKios?: string;
}): Promise<LocalAuthResult> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const fallback =
      res.status === 404 || res.status === 405
        ? `Server akun tidak tersedia pada hosting statis ini (HTTP ${res.status}).`
        : `Gagal membuat akun baru (HTTP ${res.status}).`;
    throw new Error(String(data.error || fallback));
  }
  const token = String(data.token || '');
  setLocalSessionToken(token);
  return {
    token,
    user: data.user as LocalAccountUser,
    hasSavedData: Boolean(data.hasSavedData),
    initialNamaKios: typeof data.initialNamaKios === 'string' ? data.initialNamaKios : null,
  };
}

export async function loginLocalAccount(input: {
  email: string;
  password: string;
}): Promise<LocalAuthResult> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const fallback =
      res.status === 404 || res.status === 405
        ? `Server akun tidak tersedia pada hosting statis ini (HTTP ${res.status}).`
        : `Email atau kata sandi tidak cocok (HTTP ${res.status}).`;
    throw new Error(String(data.error || fallback));
  }
  const token = String(data.token || '');
  setLocalSessionToken(token);
  return {
    token,
    user: data.user as LocalAccountUser,
    hasSavedData: Boolean(data.hasSavedData),
  };
}

export async function logoutLocalAccount(): Promise<void> {
  const token = activeLocalToken;
  setLocalSessionToken(null);
  if (!token) return;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // ignore network error on logout
  }
}

export async function fetchServerDbState(
  token: string
): Promise<{
  appState: Partial<AppDataState> | null;
  updatedAt: string | null;
  updatedBy: string | null;
}> {
  const res = await fetch('/api/db/state', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(String(data.error || 'Gagal memuat data dari database server.'));
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }
  return {
    appState: (data.appState as Partial<AppDataState> | null) || null,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
  };
}

export async function saveServerDbState(
  token: string,
  appState: AppDataState
): Promise<{ updatedAt: string | null }> {
  const res = await fetch('/api/db/state', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ appState }),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    const err = new Error(String(data.error || 'Gagal menyimpan data ke database server.'));
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }
  return {
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
  };
}
