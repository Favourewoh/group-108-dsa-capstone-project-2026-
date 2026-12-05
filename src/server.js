import { config } from './config.js';
import { openDatabase } from './db/connection.js';
import { createApp } from './http/app.js';
import { createApiRouter } from './http/routes.js';
import { createSqliteRepository } from './repositories/sqlite.js';

export function startServer(port = config.port, host = config.host) {
  const db = openDatabase(config.databasePath);
  const repository = createSqliteRepository({ db });
  const router = createApiRouter({ repository });
  const app = createApp({ router });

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

const isMain =
  process.argv[1] &&
  import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href;

if (isMain) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exitCode = 1;
  });
}