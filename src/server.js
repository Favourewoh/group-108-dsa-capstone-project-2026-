import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { openDatabase } from './db/connection.js';
import { createApp } from './http/app.js';
import { createGuards } from './http/guards.js';
import { createApiRouter } from './http/routes.js';
import { createAuthRouter } from './routes/auth.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createMaintenanceJobs } from './jobs/maintenance.js';
import { createAuthService } from './services/authService.js';
import { createSeatService } from './services/seatService.js';
import { systemClock } from './lib/clock.js';

const DEFAULT_MAINTENANCE_INTERVAL_MS = 60 * 1000;

export function startServer(port = config.port, host = config.host) {
  const db = openDatabase(config.databasePath);
  const repository = createSqliteRepository({ db });
  const clock = systemClock;
  const authService = createAuthService({
    repository,
    tokenSecret: config.tokenSecret ?? process.env.TOKEN_SECRET,
  });
  const guards = createGuards({ authService, repository });
  const ticketSecret = config.ticketSecret ?? process.env.TICKET_TOKEN_SECRET;

  const authRouter = createAuthRouter({
    authService,
    requireUser: guards.requireUser,
  });
  const router = createApiRouter({
    repository,
    authService,
    guards,
    clock,
    ticketSecret,
  });
  const app = createApp({ router, routers: [authRouter] });

  // Build 8: run scheduled maintenance (expire unpaid holds + pass on waitlist
  // offers) on an interval. `unref` so the timer never keeps the process alive.
  const seatService = createSeatService({ repository, clock });
  const maintenance = createMaintenanceJobs({ repository, clock, seatService });
  const maintenanceTimer = setInterval(() => {
    void maintenance.runOnce().catch((err) => {
      console.error('Maintenance job failed:', err?.message ?? err);
    });
  }, DEFAULT_MAINTENANCE_INTERVAL_MS);
  maintenanceTimer.unref?.();

  return new Promise((resolve, reject) => {
    const onError = (err) => {
      reject(err);
    };
    app.once('error', onError);
    app.listen(port, host, () => {
      app.off('error', onError);
      console.log(`Server listening on http://${host}:${port}`);
      resolve(app);
    });
  });
}

// Cross-platform "was this file run directly?" check.
// pathToFileURL handles Windows (C:\...) and Linux (/opt/render/...) correctly.
const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exitCode = 1;
  });
}