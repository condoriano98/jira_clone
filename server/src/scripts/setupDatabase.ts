import 'dotenv/config';
import 'reflect-metadata';

import createDatabaseConnection from '../database/createConnection';

/**
 * One-off schema creation. Runs TypeORM's `synchronize` against whatever DATABASE_URL (or the
 * DB_* variables) point at, then exits. Use this instead of letting the running app synchronize,
 * which is unsafe on serverless.
 *
 *   DB_SYNCHRONIZE=true DATABASE_URL=... npm run db:setup
 */
const setupDatabase = async (): Promise<void> => {
  if (process.env.DB_SYNCHRONIZE !== 'true') {
    console.error('Refusing to run: set DB_SYNCHRONIZE=true to confirm you want to alter schema.');
    process.exit(1);
  }

  const connection = await createDatabaseConnection();
  console.log('Schema synchronized.');
  await connection.close();
};

setupDatabase().catch(error => {
  console.error(error);
  process.exit(1);
});
