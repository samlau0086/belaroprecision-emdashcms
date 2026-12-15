import { serveSnapshot } from './lib/public-snapshots.mjs';

type EmDashHandler = (typeof import('@emdash-cms/cloudflare/worker'))['default'];
type Env = Parameters<NonNullable<EmDashHandler['fetch']>>[1] & {
  ASSETS: { fetch: typeof fetch };
  BELARO_SNAPSHOT_BUILD?: string;
};

export default {
  async fetch(request: Request, env: Env, ctx: Parameters<NonNullable<EmDashHandler['fetch']>>[2]) {
    const snapshot = env.BELARO_SNAPSHOT_BUILD === 'true' ? null : await serveSnapshot(request, env.ASSETS);
    if (snapshot) return snapshot;
    const { default: emdash } = await import('@emdash-cms/cloudflare/worker');
    const response = await emdash.fetch!(request, env, ctx);
    if (!response.headers.get('content-type')?.includes('text/html')) return response;
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'private, no-store');
    headers.set('X-Belaro-Render', 'dynamic');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
  async scheduled(...args: Parameters<NonNullable<EmDashHandler['scheduled']>>) {
    const { default: emdash } = await import('@emdash-cms/cloudflare/worker');
    return emdash.scheduled!(...args);
  },
};
