export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000').replace(/\/$/, '');
export const WS_BASE = (process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:4000').replace(/\/$/, '');
export const APP_ENV = process.env.NEXT_PUBLIC_APP_ENV || 'local';

export class ApiError extends Error {
  code: string;
  details?: unknown;
  status: number;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface ApiEnvelope<T> {
  data?: T;
  error?: { code?: string; message?: string; details?: unknown };
  meta?: Record<string, unknown>;
}

type ApiActivityListener = (pending: number) => void;
let pendingRequests = 0;
const activityListeners = new Set<ApiActivityListener>();

function notifyApiActivity(): void {
  for (const listener of activityListeners) listener(pendingRequests);
}

/** Subscribe to the number of in-flight API requests (drives the global loading bar). */
export function subscribeToApiActivity(listener: ApiActivityListener): () => void {
  activityListeners.add(listener);
  listener(pendingRequests);
  return () => {
    activityListeners.delete(listener);
  };
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  pendingRequests += 1;
  notifyApiActivity();
  try {
    return await request<T>(path, init);
  } finally {
    pendingRequests -= 1;
    notifyApiActivity();
  }
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/json');
  if (init.body !== undefined && !(init.body instanceof FormData)) headers.set('content-type', 'application/json');
  const method = (init.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    const csrf = typeof window !== 'undefined' ? window.localStorage.getItem('elysium_csrf') : null;
    if (csrf) headers.set('x-elysium-csrf', csrf);
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: 'include' });
  } catch (error: unknown) {
    throw new ApiError(0, 'NETWORK_ERROR', error instanceof Error ? error.message : 'Network request failed');
  }
  const text = await res.text();
  let parsed: ApiEnvelope<T> | T;
  try {
    parsed = text ? (JSON.parse(text) as ApiEnvelope<T> | T) : ({} as T);
  } catch {
    throw new ApiError(res.status, 'INVALID_RESPONSE', `Unexpected response from API (${res.status})`);
  }
  const envelope = parsed as ApiEnvelope<T>;
  if (!res.ok) {
    if (envelope.error) throw new ApiError(res.status, envelope.error.code || `HTTP_${res.status}`, envelope.error.message || 'Request failed', envelope.error.details);
    throw new ApiError(res.status, `HTTP_${res.status}`, 'Request failed');
  }
  if (envelope && typeof envelope === 'object' && 'data' in envelope) return envelope.data as T;
  return parsed as T;
}

export function apiErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.details && typeof error.details === 'object') {
      const record = error.details as Record<string, unknown>;
      if (Array.isArray(record.reasons)) return `${error.message}: ${record.reasons.map(String).join('; ')}`;
    }
    return error.message;
  }
  return error instanceof Error ? error.message : 'Something went wrong';
}

export function setStoredCsrf(token: string): void {
  if (typeof window !== 'undefined') window.localStorage.setItem('elysium_csrf', token);
}
