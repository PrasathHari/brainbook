import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { E2E_ENV, E2E_PORTS } from './env';

interface MockUser {
  id: string;
  aud: string;
  role: string;
  email: string;
  email_confirmed_at: string;
  confirmed_at: string;
  last_sign_in_at: string;
  app_metadata: { provider: string; providers: string[] };
  user_metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  password?: string;
}

const JWT_SECRET = 'e2e-mock-supabase-jwt-secret-key-2026';

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function signJwt(payload: Record<string, unknown>): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify(payload));
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest()
  );
  return `${header}.${body}.${signature}`;
}

function verifyJwt(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, signature] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest()
  );
  if (signature !== expectedSig) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    ) as Record<string, unknown>;
    if (typeof decoded.exp === 'number' && decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown
) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  });
  res.end(JSON.stringify(body));
}

function buildPublicUser(user: MockUser) {
  const { password: _password, ...rest } = user;
  void _password;
  return rest;
}

function buildSessionResponse(user: MockUser) {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresIn = 3600;
  const expiresAt = nowSec + expiresIn;
  const accessToken = signJwt({
    aud: 'authenticated',
    exp: expiresAt,
    iat: nowSec,
    sub: user.id,
    email: user.email,
    role: 'authenticated',
    user_metadata: user.user_metadata,
  });

  return {
    access_token: accessToken,
    token_type: 'bearer',
    expires_in: expiresIn,
    expires_at: expiresAt,
    refresh_token: `e2e-refresh-${user.id}`,
    user: buildPublicUser(user),
  };
}

function classifyWithMockGemini(promptText: string): string {
  const noteMatch = promptText.match(/USER NOTE:\s*"([\s\S]*?)"\s*Respond with exactly/i);
  const noteText = (noteMatch?.[1] ?? promptText).toLowerCase();

  if (noteText.includes('__ai_invalid_json__')) {
    return 'not-valid-json-{';
  }
  if (noteText.includes('__new_cat_suggest__')) {
    return JSON.stringify({
      category: 'book-rec',
      emoji: '📚',
      isNew: true,
    });
  }
  if (/(keyboard|buy|milk|bread|airpods|shop)/.test(noteText)) {
    return JSON.stringify({ category: 'wishlist', emoji: '🛒', isNew: false });
  }
  if (/(random access|nujabes|song|music|album|queen)/.test(noteText)) {
    return JSON.stringify({ category: 'music', emoji: '🎵', isNew: false });
  }
  if (/(pondicherry|restaurant|visit|trip|place)/.test(noteText)) {
    return JSON.stringify({ category: 'place', emoji: '📍', isNew: false });
  }
  if (/(dentist|gym|todo|task|submit)/.test(noteText)) {
    return JSON.stringify({ category: 'todo', emoji: '✅', isNew: false });
  }
  if (/(idea|brainstorm|concept)/.test(noteText)) {
    return JSON.stringify({ category: 'idea', emoji: '💡', isNew: false });
  }
  if (/(quote|saying)/.test(noteText)) {
    return JSON.stringify({ category: 'quote', emoji: '💬', isNew: false });
  }

  return JSON.stringify({ category: 'misc', emoji: '📝', isNew: false });
}

async function startMockAuthServer(): Promise<http.Server> {
  const usersById = new Map<string, MockUser>();
  const usersByEmail = new Map<string, MockUser>();
  const pkceCodes = new Map<string, MockUser>();

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      });
      res.end();
      return;
    }

    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${E2E_PORTS.supabaseAuth}`);
    const pathname = reqUrl.pathname;

    // Health check
    if (pathname === '/auth/v1/health') {
      sendJson(res, 200, { ok: true });
      return;
    }

    // Mock Google OAuth /auth/v1/authorize -> redirects back with auth_code
    if (req.method === 'GET' && pathname === '/auth/v1/authorize') {
      const redirectTo =
        reqUrl.searchParams.get('redirect_to') ||
        `${E2E_ENV.NEXT_PUBLIC_APP_URL}/auth/callback`;
      const email = 'oauth-e2e@brainbook.local';
      let user = usersByEmail.get(email);
      if (!user) {
        const nowIso = new Date().toISOString();
        user = {
          id: crypto.randomUUID(),
          aud: 'authenticated',
          role: 'authenticated',
          email,
          email_confirmed_at: nowIso,
          confirmed_at: nowIso,
          last_sign_in_at: nowIso,
          app_metadata: { provider: 'google', providers: ['google'] },
          user_metadata: { full_name: 'OAuth E2E User', name: 'OAuth E2E User' },
          created_at: nowIso,
          updated_at: nowIso,
        };
        usersById.set(user.id, user);
        usersByEmail.set(email, user);
      }

      const code = `mock-oauth-code-${crypto.randomUUID()}`;
      pkceCodes.set(code, user);

      const callbackUrl = new URL(redirectTo);
      callbackUrl.searchParams.set('code', code);

      res.writeHead(302, { Location: callbackUrl.toString() });
      res.end();
      return;
    }

    // Admin API: create user
    if (req.method === 'POST' && pathname === '/auth/v1/admin/users') {
      const body = await readJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      if (!email) {
        sendJson(res, 400, { message: 'Email is required' });
        return;
      }
      const nowIso = new Date().toISOString();
      const user: MockUser = {
        id: crypto.randomUUID(),
        aud: 'authenticated',
        role: 'authenticated',
        email,
        email_confirmed_at: nowIso,
        confirmed_at: nowIso,
        last_sign_in_at: nowIso,
        app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata:
          (body.user_metadata as Record<string, unknown>) || { full_name: 'E2E User' },
        created_at: nowIso,
        updated_at: nowIso,
        password: body.password ? String(body.password) : undefined,
      };
      usersById.set(user.id, user);
      usersByEmail.set(email, user);
      sendJson(res, 200, buildPublicUser(user));
      return;
    }

    // Admin API: get or delete user by ID
    if (pathname.startsWith('/auth/v1/admin/users/')) {
      const userId = pathname.replace('/auth/v1/admin/users/', '');
      const user = usersById.get(userId);
      if (req.method === 'GET') {
        if (!user) {
          sendJson(res, 404, { message: 'User not found' });
          return;
        }
        sendJson(res, 200, buildPublicUser(user));
        return;
      }
      if (req.method === 'DELETE') {
        if (user) {
          usersById.delete(user.id);
          usersByEmail.delete(user.email);
        }
        sendJson(res, 200, {});
        return;
      }
    }

    // Token endpoint: password, refresh_token, pkce
    if (req.method === 'POST' && pathname === '/auth/v1/token') {
      const grantType = reqUrl.searchParams.get('grant_type');
      const body = await readJsonBody(req);

      if (grantType === 'password') {
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const user = usersByEmail.get(email);
        if (!user || (user.password && user.password !== password)) {
          sendJson(res, 400, {
            error: 'invalid_grant',
            error_description: 'Invalid login credentials',
          });
          return;
        }
        sendJson(res, 200, buildSessionResponse(user));
        return;
      }

      if (grantType === 'pkce') {
        const authCode = String(body.auth_code || '');
        const user = pkceCodes.get(authCode);
        if (!user) {
          sendJson(res, 400, {
            error: 'invalid_grant',
            error_description: 'Invalid auth code',
          });
          return;
        }
        pkceCodes.delete(authCode);
        sendJson(res, 200, buildSessionResponse(user));
        return;
      }

      if (grantType === 'refresh_token') {
        const refreshToken = String(body.refresh_token || '');
        const userId = refreshToken.replace('e2e-refresh-', '');
        const user = usersById.get(userId);
        if (!user) {
          sendJson(res, 401, { message: 'Invalid refresh token' });
          return;
        }
        sendJson(res, 200, buildSessionResponse(user));
        return;
      }
    }

    // Current user verification
    if (req.method === 'GET' && pathname === '/auth/v1/user') {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const claims = verifyJwt(token);
      if (!claims || typeof claims.sub !== 'string') {
        sendJson(res, 401, { error: 'invalid_token', message: 'Invalid JWT' });
        return;
      }
      const user = usersById.get(claims.sub);
      if (!user) {
        sendJson(res, 401, { error: 'user_not_found', message: 'User not found' });
        return;
      }
      sendJson(res, 200, buildPublicUser(user));
      return;
    }

    // Sign out
    if (req.method === 'POST' && pathname === '/auth/v1/logout') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      });
      res.end();
      return;
    }

    sendJson(res, 404, { error: `Unhandled mock auth route: ${req.method} ${pathname}` });
  });

  await new Promise<void>((resolve) => {
    server.listen(E2E_PORTS.supabaseAuth, '127.0.0.1', () => resolve());
  });
  return server;
}

async function startMockGeminiServer(): Promise<http.Server> {
  const server = http.createServer(async (req, res) => {
    if (req.method === 'POST' && req.url?.includes(':generateContent')) {
      const body = await readJsonBody(req);
      const contents = body.contents as
        | Array<{ parts?: Array<{ text?: string }> }>
        | undefined;
      const promptText = contents?.[0]?.parts?.[0]?.text || '';
      const responseText = classifyWithMockGemini(promptText);

      sendJson(res, 200, {
        candidates: [
          {
            content: {
              parts: [{ text: responseText }],
              role: 'model',
            },
            finishReason: 'STOP',
          },
        ],
      });
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });

  await new Promise<void>((resolve) => {
    server.listen(E2E_PORTS.geminiMock, '127.0.0.1', () => resolve());
  });
  return server;
}

async function startEphemeralPostgres() {
  const pglite = new PGlite();
  await pglite.waitReady;

  const drizzleDir = path.join(process.cwd(), 'drizzle');
  const migrationFiles = fs
    .readdirSync(drizzleDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of migrationFiles) {
    const sqlText = fs.readFileSync(path.join(drizzleDir, file), 'utf8');
    const statements = sqlText
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await pglite.exec(stmt);
    }
  }

  const socketServer = new PGLiteSocketServer({
    db: pglite,
    host: '127.0.0.1',
    port: E2E_PORTS.postgres,
    maxConnections: 30,
  });
  await socketServer.start();

  return { pglite, socketServer };
}

async function main() {
  const testEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ...E2E_ENV,
  };

  console.log('[E2E] Starting ephemeral PGlite Postgres...');
  const { pglite, socketServer } = await startEphemeralPostgres();

  console.log('[E2E] Starting local Mock Supabase Auth server...');
  const authServer = await startMockAuthServer();

  console.log('[E2E] Starting local Mock Gemini AI server...');
  const geminiServer = await startMockGeminiServer();

  console.log('[E2E] Building Next.js test bundle (.next-e2e)...');
  const buildResult = spawnSync(
    'npx',
    ['next', 'build', '--webpack'],
    {
      cwd: process.cwd(),
      env: testEnv,
      stdio: 'inherit',
    }
  );

  if (buildResult.status !== 0) {
    await Promise.all([
      new Promise<void>((r) => authServer.close(() => r())),
      new Promise<void>((r) => geminiServer.close(() => r())),
      socketServer.stop().then(() => pglite.close()),
    ]);
    process.exit(buildResult.status ?? 1);
  }

  console.log(`[E2E] Starting Next.js test server on port ${E2E_PORTS.app}...`);
  const nextProc: ChildProcess = spawn(
    'npx',
    ['next', 'start', '-p', String(E2E_PORTS.app), '-H', '127.0.0.1'],
    {
      cwd: process.cwd(),
      env: testEnv,
      stdio: 'inherit',
    }
  );

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('[E2E] Shutting down local test environment...');
    nextProc.kill('SIGTERM');
    await Promise.allSettled([
      new Promise<void>((r) => authServer.close(() => r())),
      new Promise<void>((r) => geminiServer.close(() => r())),
      socketServer.stop().then(() => pglite.close()),
    ]);
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  nextProc.on('exit', (code) => {
    if (!shuttingDown) {
      process.exit(code ?? 1);
    }
  });
}

main().catch((err) => {
  console.error('[E2E] Fatal startup error:', err);
  process.exit(1);
});
