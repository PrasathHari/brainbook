import {
  isAuthRetryableFetchError,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js';

export interface AuthCookie {
  name: string;
  value: string;
}

const BASE64_PREFIX = 'base64-';
const AUTH_COOKIE_RE = /^(sb-.+-auth-token)(?:\.(\d+))?$/;

export function isNetworkAuthError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  if (isAuthRetryableFetchError(error)) return true;

  const maybeErr = error as {
    name?: string;
    status?: number;
    message?: string;
    cause?: { code?: string; message?: string };
  };
  if (
    maybeErr.name === 'AuthRetryableFetchError' ||
    maybeErr.name === 'AuthUnknownError'
  ) {
    return true;
  }
  if (maybeErr.status === 0) return true;

  const msg = `${maybeErr.message || ''} ${maybeErr.cause?.code || ''} ${
    maybeErr.cause?.message || ''
  }`.toLowerCase();

  return (
    msg.includes('fetch failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('enotfound') ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('eai_again') ||
    msg.includes('ehostunreach') ||
    msg.includes('enetunreach')
  );
}

function decodeBase64Url(input: string): string | null {
  try {
    const raw = input.startsWith(BASE64_PREFIX)
      ? input.slice(BASE64_PREFIX.length)
      : input;
    const base64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (base64.length % 4)) % 4;
    const padded = base64 + '='.repeat(padLength);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function extractUserFromAuthCookies(cookies: AuthCookie[]): User | null {
  const groups = new Map<string, Array<{ index: number; value: string }>>();

  for (const cookie of cookies) {
    const match = AUTH_COOKIE_RE.exec(cookie.name);
    if (!match) continue;
    const baseName = match[1];
    const index = match[2] ? Number(match[2]) : 0;
    const existing = groups.get(baseName) || [];
    existing.push({ index, value: cookie.value });
    groups.set(baseName, existing);
  }

  for (const chunks of groups.values()) {
    chunks.sort((a, b) => a.index - b.index);
    const combined = chunks.map((c) => c.value).join('');
    const jsonStr = combined.startsWith(BASE64_PREFIX)
      ? decodeBase64Url(combined)
      : combined;
    if (!jsonStr) continue;

    try {
      const parsed = JSON.parse(jsonStr) as {
        access_token?: string;
        refresh_token?: string;
        user?: User;
      };
      if (
        parsed &&
        typeof parsed === 'object' &&
        parsed.user &&
        typeof parsed.user.id === 'string' &&
        (parsed.access_token || parsed.refresh_token)
      ) {
        return parsed.user;
      }
    } catch {
      // Ignore malformed cookie chunks
    }
  }

  return null;
}

export async function getAuthenticatedUser(
  supabase: SupabaseClient,
  cookies: AuthCookie[]
): Promise<{ user: User | null; offlineSession: boolean }> {
  try {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (user) {
      return { user, offlineSession: false };
    }

    if (!isNetworkAuthError(error)) {
      return { user: null, offlineSession: false };
    }
  } catch (err) {
    if (!isNetworkAuthError(err)) {
      return { user: null, offlineSession: false };
    }
  }

  // Supabase Auth endpoint is unreachable: fall back to the local session cookie
  // so offline refreshes do not erroneously kick signed-in users back to /login.
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.user) {
      return { user: session.user, offlineSession: true };
    }
  } catch {
    // Fall through to cookie parsing if refresh attempt fails offline
  }

  const cookieUser = extractUserFromAuthCookies(cookies);
  if (cookieUser) {
    return { user: cookieUser, offlineSession: true };
  }

  return { user: null, offlineSession: false };
}

export async function requireServerUser(
  supabase: SupabaseClient
): Promise<User> {
  try {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (user) {
      return user;
    }

    if (isNetworkAuthError(error)) {
      throw new Error('OFFLINE_NETWORK_UNAVAILABLE');
    }
    throw new Error('Unauthorized');
  } catch (err) {
    if (err instanceof Error && err.message === 'Unauthorized') {
      throw err;
    }
    if (isNetworkAuthError(err)) {
      throw new Error('OFFLINE_NETWORK_UNAVAILABLE');
    }
    throw err;
  }
}

export function isConnectivityFailure(error: unknown): boolean {
  if (isNetworkAuthError(error)) return true;
  if (!error || typeof error !== 'object') return false;

  const maybeErr = error as {
    code?: string;
    message?: string;
    cause?: { code?: string; message?: string };
  };
  const code = (maybeErr.code || maybeErr.cause?.code || '').toUpperCase();
  if (
    [
      'ECONNREFUSED',
      'ENOTFOUND',
      'ETIMEDOUT',
      'EAI_AGAIN',
      'EHOSTUNREACH',
      'ENETUNREACH',
      'CONNECT_TIMEOUT',
      'CONNECTION_ENDED',
      'CONNECTION_DESTROYED',
    ].includes(code)
  ) {
    return true;
  }

  const msg = `${maybeErr.message || ''} ${maybeErr.cause?.message || ''}`.toLowerCase();
  return (
    msg.includes('offline_network_unavailable') ||
    msg.includes('connect_timeout') ||
    msg.includes('connection terminated') ||
    msg.includes('connection refused') ||
    msg.includes('getaddrinfo')
  );
}
