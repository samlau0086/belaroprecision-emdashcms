const privateCookies = new Set(['astro-session', 'emdash-edit-mode', 'emdash_session']);
const trackingParameters = new Set(['gclid', 'dclid', 'fbclid', 'msclkid', 'gbraid', 'wbraid']);
export const snapshotPrefix = '/__public-snapshots';

export function publicPath(pathname) {
  if (/%(?:2f|5c)/i.test(pathname)) return null;
  try { pathname = decodeURIComponent(pathname); } catch { return null; }
  if (!pathname.startsWith('/') || pathname.startsWith('//') || /[%\\.\u0000-\u0020?#]/u.test(pathname)) return null;
  if (/^\/(?:_emdash|api|healthz)(?:\/|$)/.test(pathname)) return null;
  return pathname === '/' ? '/' : `${pathname.replace(/\/+$/, '')}/`;
}

export function canServeSnapshot(request) {
  if (!['GET', 'HEAD'].includes(request.method) || request.headers.has('authorization') ||
      request.headers.get('upgrade')) return false;
  const url = new URL(request.url);
  if (!publicPath(url.pathname)) return false;
  for (const name of url.searchParams.keys()) {
    if (!name.startsWith('utm_') && !trackingParameters.has(name)) return false;
  }
  // 这里只决定是否绕过快照；会话和预览的真实性仍由 EmDash 验证。
  return !(request.headers.get('cookie') || '').split(';').some(part =>
    privateCookies.has(part.trim().split('=')[0]));
}

export async function serveSnapshot(request, assets) {
  const path = new URL(request.url).pathname;
  if (path === snapshotPrefix || path.startsWith(`${snapshotPrefix}/`)) {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!canServeSnapshot(request)) return null;
  const normalized = publicPath(path);
  const key = `${snapshotPrefix}${normalized === '/' ? '/index' : normalized.slice(0, -1)}.html`;
  const url = new URL(key, request.url);
  const response = await assets.fetch(new Request(url, { method: request.method }));
  if (response.status === 404) return null;
  if (response.status !== 200 || !response.headers.get('content-type')?.includes('text/html')) {
    throw new Error('公开快照资源响应异常');
  }
  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  // 浏览器每次验证，避免登录后仍显示本机旧 HTML；共享缓存不得绕过登录态分流。
  headers.set('Cache-Control', 'private, no-cache');
  headers.set('Vary', 'Cookie, Authorization');
  headers.set('X-Belaro-Render', 'snapshot');
  return new Response(request.method === 'HEAD' ? null : response.body, { status: 200, headers });
}
