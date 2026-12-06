import { createRouter } from '../http/router.js';
import { createRateLimiter, getClientIp } from '../lib/rateLimit.js';

export function createAuthRouter({
  authService,
  requireUser,
  loginRateLimiter = createRateLimiter({ windowMs: 60_000, maxAttempts: 10 }),
}) {
  const router = createRouter();

  router.post('/api/auth/signup', async ({ body }) => {
    const result = await authService.signup(body);
    return { status: 201, body: result };
  });

  router.post('/api/auth/login', async ({ req, body }) => {
    loginRateLimiter.consume(getClientIp(req));
    const result = await authService.login(body);
    return { status: 200, body: result };
  });

  router.get('/api/auth/me', async ({ req }) => {
    const user = await requireUser(req);
    return { status: 200, body: { user } };
  });

  return router;
}