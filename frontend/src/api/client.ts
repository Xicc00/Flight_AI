const TOKEN_KEY = 'flightpulse.token';
const WS_KEY = 'flightpulse.workspace_id';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getStoredWorkspaceId(): number | null {
  const v = localStorage.getItem(WS_KEY);
  return v && /^\d+$/.test(v) ? Number(v) : null;
}

export function setStoredWorkspaceId(id: number | null): void {
  if (id != null) localStorage.setItem(WS_KEY, String(id));
  else localStorage.removeItem(WS_KEY);
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const wsId = getStoredWorkspaceId();
  const headers = new Headers(options.headers || {});

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (wsId != null) {
    headers.set('X-Workspace-Id', String(wsId));
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      detail = data.detail || data.message || detail;
    } catch {
      // ignore non-json error
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}
