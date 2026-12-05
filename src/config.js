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
  });
}

export const config = loadConfig();