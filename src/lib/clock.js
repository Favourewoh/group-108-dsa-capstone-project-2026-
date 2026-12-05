export function createClock(now = () => new Date()) {
  return {
    now() {
      const value = now();
      return value instanceof Date ? value : new Date(value);
    },
    nowMs() {
      return this.now().getTime();
    },
    iso() {
      return this.now().toISOString();
    },
  };
}

export const systemClock = createClock();
