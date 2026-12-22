import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

declare global {
  // eslint-disable-next-line no-var
  var _pgClient: postgres.Sql | undefined;
}

const connectionString = process.env.DATABASE_URL || '';

function createDbClient() {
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

export const db = createDbClient();
export * from './schema';

