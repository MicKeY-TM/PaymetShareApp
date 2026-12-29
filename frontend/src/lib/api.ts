export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
}

const TOKEN_KEY = 'pymet_tokens_v1';
const OFFLINE_DRAFTS_KEY = 'pymet_offline_expense_drafts_v1';

export function getStoredTokens(): SessionTokens | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as SessionTokens) : null;
  } catch {
    return null;
  }
}

export function setStoredTokens(tokens: SessionTokens | null): void {
  if (!tokens) {
    localStorage.removeItem(TOKEN_KEY);
  } else {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens));
  }
}

export interface OfflineExpenseDraft {
  idempotencyKey: string;
  createdAt: string;
  payload: Record<string, unknown>;
}

export function getOfflineDrafts(): OfflineExpenseDraft[] {
  try {
    const raw = localStorage.getItem(OFFLINE_DRAFTS_KEY);
    return raw ? (JSON.parse(raw) as OfflineExpenseDraft[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineDraft(draft: OfflineExpenseDraft): void {
  const drafts = getOfflineDrafts();
  drafts.push(draft);
  localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(drafts));
}

export function removeOfflineDraft(idempotencyKey: string): void {
  const drafts = getOfflineDrafts().filter((d) => d.idempotencyKey !== idempotencyKey);
  localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(drafts));
}

let inflightRefresh: Promise<SessionTokens | null> | null = null;

async function refreshSessionSingleFlight(refreshToken: string): Promise<SessionTokens | null> {
  if (inflightRefresh) return inflightRefresh;
  inflightRefresh = (async () => {
    try {
      const refreshRes = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ refreshToken }),
      });
      if (!refreshRes.ok) {
        setStoredTokens(null);
        return null;
      }
      const next = (await refreshRes.json()) as SessionTokens;
      setStoredTokens({ accessToken: next.accessToken, refreshToken: next.refreshToken });
      return { accessToken: next.accessToken, refreshToken: next.refreshToken };
    } catch {
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();
  return inflightRefresh;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const tokens = getStoredTokens();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (tokens?.accessToken) {
    headers.set('Authorization', `Bearer ${tokens.accessToken}`);
  }

  let res = await fetch(`/api/v1${path}`, { ...init, headers, credentials: 'include' });

  if (res.status === 401 && tokens?.refreshToken && !path.startsWith('/auth/refresh')) {
    const next = await refreshSessionSingleFlight(tokens.refreshToken);
    if (next?.accessToken) {
      headers.set('Authorization', `Bearer ${next.accessToken}`);
      res = await fetch(`/api/v1${path}`, { ...init, headers, credentials: 'include' });
    }
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ message: `HTTP ${res.status}` }));
    const msg = Array.isArray(errBody.message)
      ? errBody.message.join(', ')
      : String(errBody.message ?? `HTTP ${res.status}`);
    throw new Error(msg);
  }

  return (await res.json()) as T;
}
