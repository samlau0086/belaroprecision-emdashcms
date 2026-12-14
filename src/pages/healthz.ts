import { getSiteSettings } from 'emdash';

export const prerender = false;

export async function GET() {
  try {
    // 验证 CMS 能读取数据库，避免仅 Node 进程存活就放行发布。
    await getSiteSettings();
  } catch {
    return new Response('unavailable', {
      status: 503,
      headers: { 'cache-control': 'no-store' },
    });
  }
  return new Response('ok', {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}
