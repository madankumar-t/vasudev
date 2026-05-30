// Thin fetch wrapper that injects the JWT and parses JSON / errors consistently.

const TOKEN_KEY = 'cepm_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function handle(res) {
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const body = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    const message = (body && body.error) || `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  return body;
}

function authHeaders(extra = {}) {
  const token = getToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

export const api = {
  async get(path) {
    const res = await fetch(`/api${path}`, { headers: authHeaders() });
    return handle(res);
  },
  async post(path, data) {
    const res = await fetch(`/api${path}`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(data),
    });
    return handle(res);
  },
  async put(path, data) {
    const res = await fetch(`/api${path}`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(data),
    });
    return handle(res);
  },
  async del(path) {
    const res = await fetch(`/api${path}`, { method: 'DELETE', headers: authHeaders() });
    return handle(res);
  },
  // For multipart/form-data (file uploads). Do NOT set Content-Type manually.
  async upload(path, formData, method = 'POST') {
    const res = await fetch(`/api${path}`, {
      method,
      headers: authHeaders(),
      body: formData,
    });
    return handle(res);
  },
};

// Uploaded files are served statically by the server (proxied by Vite in dev).
export function fileUrl(relPath) {
  return relPath || null;
}
