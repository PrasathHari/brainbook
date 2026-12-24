import { getCloudflareContext } from '@opennextjs/cloudflare';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

type DbClient = ReturnType<typeof createNodeDbClient>;

declare global {
  // eslint-disable-next-line no-var
  var _pgClient: postgres.Sql | undefined;
}

function createNodeDbClient(connectionString: string) {
  if (!connectionString) {
    // Provide a dummy client during build or when DATABASE_URL is not set
    const dummyClient = postgres('postgresql://dummy:dummy@localhost:5432/dummy', {
      max: 1,
      connect_timeout: 1,
      prepare: false,
    });
    return drizzle(dummyClient, { schema });
  }

  const maxConnections = process.env.DB_MAX_CONNECTIONS
    ? Number(process.env.DB_MAX_CONNECTIONS)
    : undefined;

  const client =
    globalThis._pgClient ??
    postgres(connectionString, {
      prepare: false,
      ...(maxConnections ? { max: maxConnections } : {}),
    });

  if (process.env.NODE_ENV !== 'production') {
    globalThis._pgClient = client;
  }

  return drizzle(client, { schema });
}

function getCloudflareEnv():
  | { HYPERDRIVE?: { connectionString?: string }; DATABASE_URL?: string }
  | null {
  try {
    const context = getCloudflareContext();
    return (
      (context?.env as {
        HYPERDRIVE?: { connectionString?: string };
        DATABASE_URL?: string;
      }) ?? null
    );
  } catch {
    // Not executing inside a Cloudflare Worker request context (local dev, E2E, CLI)
    return null;
  }
}

let cachedNodeDb: DbClient | undefined;

export function getDb(): DbClient {
  const cfEnv = getCloudflareEnv();
  if (cfEnv) {
    // On Cloudflare Workers, always create a per-request client (never reuse TCP sockets across requests)
    const connectionString =
      cfEnv.HYPERDRIVE?.connectionString ||
      cfEnv.DATABASE_URL ||
      process.env.DATABASE_URL ||
      '';
    const client = postgres(connectionString, {
      prepare: false,
      max: 1,
    });
    return drizzle(client, { schema });
  }

  if (!cachedNodeDb || process.env.NODE_ENV === 'test') {
    cachedNodeDb = createNodeDbClient(process.env.DATABASE_URL || '');
  }
  return cachedNodeDb;
}

// Backward-compatible lazy proxy so existing `db.*` imports resolve the right runtime client
export const db: DbClient = new Proxy({} as DbClient, {
  get(_target, prop, receiver) {
    const client = getDb();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});

export * from './schema';
