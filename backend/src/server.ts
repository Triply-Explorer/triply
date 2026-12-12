import { app } from './app.js';
import { disconnectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { isDatabaseHealthy } from './services/database.service.js';
import { describeDatabaseError } from './utils/databaseError.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

// Express 5 passes listen errors (e.g. EADDRINUSE) to this callback.
const server = app.listen(env.PORT, (error?: Error) => {
  if (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }

  console.log(`Triply API listening on port ${env.PORT} (${env.NODE_ENV})`);

  // Report database reachability without blocking startup: the API stays up
  // (and /api/v1/health keeps answering) even when the database is down.
  void isDatabaseHealthy().then((healthy) => {
    if (healthy) {
      console.log('Database connection verified');
    } else {
      console.warn('Database is not reachable; /api/v1/health/db will report 503');
    }
  });
});

let shuttingDown = false;

function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`${signal} received, shutting down...`);

  // Don't let a hanging request or database call block the exit forever.
  setTimeout(() => {
    console.error('Graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();

  server.close((closeError) => {
    disconnectDatabase()
      .catch((dbError: unknown) => {
        console.error('Failed to disconnect from database:', describeDatabaseError(dbError));
      })
      .finally(() => process.exit(closeError ? 1 : 0));
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
