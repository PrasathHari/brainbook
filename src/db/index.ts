import { getCloudflareContext } from '@opennextjs/cloudflare';
import { drizzle } from 'drizzle-orm/postgres-js';
import { after } from 'next/server';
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

  globalThis._pgClient = client;

  return drizzle(client, { schema });
}

type CloudflareContext = ReturnType<typeof getCloudflareContext>;

function getSafeCloudflareContext(): CloudflareContext | null {
  try {
    return getCloudflareContext() ?? null;
  } catch {
    // Not executing inside a Cloudflare Worker request context (local dev, E2E, CLI)
    return null;
  }
}

let cachedNodeDb: DbClient | undefined;

export function getDb(): DbClient {
  const cfContext = getSafeCloudflareContext();
  if (cfContext) {
    const cfEnv = cfContext.env as {
      HYPERDRIVE?: { connectionString?: string };
      DATABASE_URL?: string;
    };
    const connectionString =
      cfEnv?.HYPERDRIVE?.connectionString ||
      cfEnv?.DATABASE_URL ||
      process.env.DATABASE_URL ||
      '';
    if (!connectionString) {
      throw new Error(
        'Missing database connection string (HYPERDRIVE binding or DATABASE_URL).'
      );
    }

    // On Cloudflare Workers, never cache/share a Postgres client or TCP socket
    // across queries or requests (reusing cfContext/ctx stalled I/O and waitUntil()).
    const client = postgres(connectionString, {
      prepare: false,
      max: 1,
      max_pipeline: 1,
      idle_timeout: 5,
      connect_timeout: 10,
      query_timeout: 15,
      fetch_types: false,
    });

    // Close the socket after the response finishes so Cloudflare Workers does not
    // cancel waitUntil() on an open connection.
    try {
      after(async () => {
        try {
          await client.end({ timeout: 2 });
        } catch {
          // Ignore errors when closing an already-closed or failed socket
        }
      });
    } catch {
      // Ignore if invoked outside a Next.js request scope that supports after()
    }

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
