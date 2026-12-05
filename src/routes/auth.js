import { createRouter } from '../http/router.js';

export function createAuthRouter({ authService, requireUser }) {
  const router = createRouter();

  router.post('/api/auth/signup', async ({ body }) => {
    const result = await authService.signup(body);
    return { status: 201, body: result };
  });

  router.post('/api/auth/login', async ({ body }) => {
    const result = await authService.login(body);
    return { status: 200, body: result };
  });

  router.get('/api/auth/me', async ({ req }) => {
    const user = await requireUser(req);
    return { status: 200, body: { user } };
  });

  return router;
}