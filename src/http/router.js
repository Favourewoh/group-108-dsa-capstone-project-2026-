function normalizePathname(rawUrl) {
  const parsed = new URL(rawUrl ?? '/', 'http://localhost');
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    return parsed.pathname.slice(0, -1);
  }
  return parsed.pathname;
}

function compileRoute(method, pattern, handler) {
  const upperMethod = String(method).toUpperCase();
  const segments = pattern.split('/').filter(Boolean);
  const paramNames = [];

  const parts = segments.map((seg) => {
    if (seg.startsWith(':')) {
      const name = seg.slice(1);
      if (!name) {
        throw new Error(`Invalid route parameter in pattern "${pattern}"`);
      }
      paramNames.push(name);
      return '([^/]+)';
    }
    return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });

  const regex =
    parts.length === 0
      ? /^\/$/
      : new RegExp(`^/${parts.join('/')}$`);

  return {
    method: upperMethod,
    pattern,
    regex,
    paramNames,
    handler,
  };
}

export function createRouter() {
  const routes = [];

  function register(method, pattern, handler) {
    if (typeof handler !== 'function') {
      throw new TypeError('Route handler must be a function');
    }
    routes.push(compileRoute(method, pattern, handler));
    return router;
  }

  function match(method, urlOrPath) {
    const upperMethod = String(method ?? '').toUpperCase();
    const pathname = normalizePathname(urlOrPath);

    for (const route of routes) {
      if (route.method !== upperMethod) continue;
      const matchResult = pathname.match(route.regex);
      if (!matchResult) continue;

      const params = {};
      route.paramNames.forEach((name, idx) => {
        params[name] = decodeURIComponent(matchResult[idx + 1]);
      });

      return {
        handler: route.handler,
        params,
        pathname,
      };
    }

    return null;
  }

  const router = {
    register,
    get: (pattern, handler) => register('GET', pattern, handler),
    post: (pattern, handler) => register('POST', pattern, handler),
    put: (pattern, handler) => register('PUT', pattern, handler),
    patch: (pattern, handler) => register('PATCH', pattern, handler),
    delete: (pattern, handler) => register('DELETE', pattern, handler),
    match,
  };

  return router;
}