import { IncomingMessage, ServerResponse } from 'http';

import app from '../server/src/app';
import createDatabaseConnection from '../server/src/database/createConnection';

/**
 * Vercel function entry. This is the only file under /api - everything else lives in ../server.
 *
 * Do not import npm packages here. There is no node_modules at the repository root, so a bare
 * specifier would fail to resolve; only relative imports into ../server (which resolves against
 * server/node_modules) and Node built-ins are safe. Adding a second file under /api is also
 * unsafe - Vercel turns every file in this directory into its own function.
 *
 * vercel.json rewrites /api/* here, but the Express app in ../server/src/app.ts mounts its
 * routes at the root ("/issues", "/project", ...). Strip the prefix so both agree.
 */
const API_PREFIX = /^\/api(?=[/?]|$)/;

const stripApiPrefix = (url: string): string => {
  if (!API_PREFIX.test(url)) {
    return url;
  }
  const stripped = url.replace(API_PREFIX, '');
  if (stripped === '') {
    return '/';
  }
  return stripped.startsWith('/') ? stripped : `/${stripped}`;
};

const respondWithDatabaseError = (res: ServerResponse): void => {
  res.statusCode = 503;
  res.setHeader('Content-Type', 'application/json');
  // Same envelope middleware/errors.ts produces, so the client can surface it as a toast
  // instead of falling through to its generic "check your internet connection" message.
  res.end(
    JSON.stringify({
      error: {
        message: 'Could not reach the database. Please try again in a moment.',
        code: 'DATABASE_UNAVAILABLE',
        status: 503,
        data: {},
      },
    }),
  );
};

const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  req.url = stripApiPrefix(req.url || '/');

  try {
    await createDatabaseConnection();
  } catch (error) {
    console.error('Database connection failed', error);
    respondWithDatabaseError(res);
    return;
  }

  // Express is fire-and-forget, but the function must stay alive until the response is
  // actually written or the platform may tear the invocation down mid-flight.
  await new Promise<void>(resolve => {
    res.on('finish', resolve);
    res.on('close', resolve);
    (app as any)(req, res);
  });
};

export default handler;
