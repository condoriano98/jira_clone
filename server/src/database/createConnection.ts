import { Connection, ConnectionOptions, createConnection, getConnectionManager } from 'typeorm';

import * as entities from '../entities';

/**
 * In production (Vercel + Supabase) we connect through a single DATABASE_URL pointing at
 * Supabase's transaction pooler. Locally we keep the discrete DB_* variables so the setup
 * described in the README keeps working unchanged.
 */
const buildConnectionOptions = (): ConnectionOptions => {
  const shared = {
    type: 'postgres' as const,
    entities: Object.values(entities),
    // Schema is managed explicitly (see server/db/schema.sql). Never synchronize on a cold
    // start - it would run DDL on every new serverless instance.
    synchronize: process.env.DB_SYNCHRONIZE === 'true',
    // Small pool per instance - the Supabase pooler does the real pooling. Kept above 1 so the
    // guest-account seed (~20 inserts) does not serialize onto a single client.
    extra: {
      max: Number(process.env.DB_POOL_MAX) || 3,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 10000,
    },
  };

  if (process.env.DATABASE_URL) {
    return {
      ...shared,
      url: process.env.DATABASE_URL,
      // Supabase presents a certificate we cannot verify against the function's trust store.
      ssl: { rejectUnauthorized: false },
    };
  }

  return {
    ...shared,
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
  };
};

const openConnection = (): Promise<Connection> => {
  const manager = getConnectionManager();

  if (manager.has('default')) {
    const existing = manager.get('default');
    return existing.isConnected ? Promise.resolve(existing) : existing.connect();
  }

  return createConnection(buildConnectionOptions());
};

let pendingConnection: Promise<Connection> | null = null;

/**
 * Serverless instances stay warm and serve many requests, so the connection has to be cached.
 *
 * The cached promise is checked first on purpose: TypeORM's `createConnection` registers the
 * connection with the manager synchronously, before it finishes connecting. Consulting the
 * manager first would let a second concurrent request see a registered-but-not-yet-connected
 * connection and call `connect()` on it a second time.
 *
 * A rejected promise is never cached, otherwise one failed cold start would poison every
 * later request on that instance.
 */
const createDatabaseConnection = (): Promise<Connection> => {
  if (!pendingConnection) {
    pendingConnection = openConnection().catch(error => {
      pendingConnection = null;
      throw error;
    });
  }

  return pendingConnection;
};

export default createDatabaseConnection;
