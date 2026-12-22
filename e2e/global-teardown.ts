import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { eq } from 'drizzle-orm';
import { users } from '../src/db/schema';
import { E2E_ENV } from './env';

const AUTH_DIR = path.join(process.cwd(), 'playwright', '.auth');
const META_PATH = path.join(AUTH_DIR, 'meta.json');

export default async function globalTeardown() {
  if (!fs.existsSync(META_PATH)) {
    return;
  }

  try {
    const meta = JSON.parse(fs.readFileSync(META_PATH, 'utf8')) as {
      userId: string;
      email: string;
    };

    const pgClient = postgres(E2E_ENV.DATABASE_URL, { prepare: false, max: 1 });
    const db = drizzle(pgClient);
    if (meta.userId) {
      await db.delete(users).where(eq(users.id, meta.userId));
    }
    await pgClient.end();

    const admin = createClient(
      E2E_ENV.NEXT_PUBLIC_SUPABASE_URL,
      E2E_ENV.SUPABASE_SECRET_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );
    if (meta.userId) {
      await admin.auth.admin.deleteUser(meta.userId);
    }
  } catch {
    // Ephemeral DB & auth server may already be tearing down
  } finally {
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  }
}
