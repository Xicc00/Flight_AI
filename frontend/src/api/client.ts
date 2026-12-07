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

function authHeaders(options: RequestInit = {}): Headers {
  const token = getStoredToken();
  const wsId = getStoredWorkspaceId();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (wsId != null) {
    headers.set('X-Workspace-Id', String(wsId));
  }
  return headers;
}

async function errorDetail(res: Response): Promise<string> {
  let detail = `HTTP ${res.status}`;
  try {
    const data = await res.json();
    detail = data.detail || data.message || detail;
  } catch {
    // ignore non-json error
  }
  return detail;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = authHeaders(options);
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    throw new Error(await errorDetail(res));
  }
  return res.json() as Promise<T>;
}

export async function apiFetchText(path: string, options: RequestInit = {}): Promise<string> {
  const res = await fetch(path, { ...options, headers: authHeaders(options) });
  if (!res.ok) {
    throw new Error(await errorDetail(res));
  }
  return res.text();
}

/** Opens (or downloads) an HTML page that needs the sign-in token, such as the weekly report. */
export async function openAuthedHtml(path: string, opts: { download?: string } = {}): Promise<void> {
  // Open the tab right away (inside the click) so pop-up blockers allow it; fill it when the page arrives.
  const win = opts.download ? null : window.open('', '_blank');
  try {
    const html = await apiFetchText(path);
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    if (opts.download) {
      const a = document.createElement('a');
      a.href = url;
      a.download = opts.download;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } else if (win) {
      win.location.href = url;
    } else {
      window.open(url, '_blank');
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    win?.close();
    throw e;
  }
}
