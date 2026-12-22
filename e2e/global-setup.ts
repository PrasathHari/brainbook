import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { eq } from 'drizzle-orm';
import { users, categories, DEFAULT_CATEGORIES } from '../src/db/schema';
import { E2E_ENV } from './env';

const AUTH_DIR = path.join(process.cwd(), 'playwright', '.auth');
export const STORAGE_STATE_PATH = path.join(AUTH_DIR, 'user.json');
export const META_PATH = path.join(AUTH_DIR, 'meta.json');

export default async function globalSetup() {
  const supabaseUrl = E2E_ENV.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = E2E_ENV.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secretKey = E2E_ENV.SUPABASE_SECRET_KEY;
  const databaseUrl = E2E_ENV.DATABASE_URL;

  fs.mkdirSync(AUTH_DIR, { recursive: true });

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const email = `e2e-${Date.now()}@brainbook.local`;
  const password = `E2ePass!${Date.now()}`;

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: 'BrainBook E2E User' },
  });

  if (createErr || !created.user) {
    throw new Error(`Failed to create E2E test user: ${createErr?.message}`);
  }

  const userId = created.user.id;

  // Upsert user row and seed default categories in ephemeral Postgres
  const pgClient = postgres(databaseUrl, { prepare: false, max: 1 });
  const db = drizzle(pgClient);

  await db
    .insert(users)
    .values({
      id: userId,
      email,
      displayName: 'BrainBook E2E User',
    })
    .onConflictDoNothing();

  const existingCats = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.userId, userId))
    .limit(1);

  if (existingCats.length === 0) {
    await db
      .insert(categories)
      .values(
        DEFAULT_CATEGORIES.map((cat) => ({
          userId,
          name: cat.name,
          emoji: cat.emoji,
          isDefault: true,
          sortOrder: cat.sortOrder,
        }))
      )
      .onConflictDoNothing();
  }

  await pgClient.end();

  // Mint real Supabase SSR cookies using createServerClient against local mock GoTrue
  const cookieJar = new Map<
    string,
    {
      name: string;
      value: string;
      domain: string;
      path: string;
      expires: number;
      httpOnly: boolean;
      secure: boolean;
      sameSite: 'Lax' | 'Strict' | 'None';
    }
  >();

  const ssrClient = createServerClient(supabaseUrl, publishableKey, {
    cookies: {
      getAll() {
        return Array.from(cookieJar.values()).map(({ name, value }) => ({
          name,
          value,
        }));
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          if (!value) {
            cookieJar.delete(name);
            continue;
          }
          const maxAge =
            typeof options?.maxAge === 'number' ? options.maxAge : 3600;
          cookieJar.set(name, {
            name,
            value,
            domain: '127.0.0.1',
            path: options?.path || '/',
            expires: Math.floor(Date.now() / 1000) + maxAge,
            httpOnly: Boolean(options?.httpOnly),
            secure: false,
            sameSite: 'Lax',
          });
        }
      },
    },
  });

  const { error: signInErr } = await ssrClient.auth.signInWithPassword({
    email,
    password,
  });

  if (signInErr) {
    await admin.auth.admin.deleteUser(userId);
    throw new Error(`Failed to sign in E2E user: ${signInErr.message}`);
  }

  const cookies = Array.from(cookieJar.values());
  if (cookies.length === 0) {
    await admin.auth.admin.deleteUser(userId);
    throw new Error('No Supabase auth cookies generated during E2E setup');
  }

  fs.writeFileSync(
    STORAGE_STATE_PATH,
    JSON.stringify({ cookies, origins: [] }, null, 2)
  );
  fs.writeFileSync(META_PATH, JSON.stringify({ userId, email }, null, 2));
}
