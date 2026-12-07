import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.resolve(__dirname, '../data/ticketing.db');

export function loadConfig(env = process.env) {
  const rawPort = env.PORT;
  let port = 3000;

  if (rawPort !== undefined && rawPort !== '') {
    const parsed = Number(rawPort);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
      throw new RangeError(`Invalid PORT value: "${rawPort}". Expected an integer between 1 and 65535.`);
    }
    port = parsed;
  }

  return Object.freeze({
    port,
    host: env.HOST || '0.0.0.0',
    databasePath: env.DATABASE_PATH || DEFAULT_DB_PATH,
    tokenSecret: env.TOKEN_SECRET,
    ticketSecret: env.TICKET_TOKEN_SECRET,
  });
}

export const config = loadConfig();