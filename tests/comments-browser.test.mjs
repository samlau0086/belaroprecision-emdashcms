import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdtemp, mkdir, symlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { chromium } from 'playwright';
import { ulid } from 'ulidx';

test('隔离 EmDash：真实多层提交、审核、投票持久化和桌面手机交互', {
  skip: process.env.COMMENTS_BROWSER_TEST !== '1', timeout: 180000,
}, async () => {
  const root = resolve('.');
  const directory = await mkdtemp(join(root, 'data', 'comments-test-'));
  await mkdir(join(directory, 'data'));
  const source = new DatabaseSync(join(root, 'data', 'emdash.db'), { readOnly: true });
  const before = source.prepare('SELECT COUNT(*) AS n FROM _emdash_comments').get().n;
  await backup(source, join(directory, 'data', 'emdash.db'));
  const db = new DatabaseSync(join(directory, 'data', 'emdash.db'));
  db.exec("UPDATE _emdash_collections SET comments_moderation='none' WHERE slug='posts'");
  db.exec('UPDATE ec_posts SET author_id=NULL');
  db.exec('DELETE FROM _emdash_comment_reactions; DELETE FROM _emdash_comments; DELETE FROM _emdash_rate_limits;');
  const posts = db.prepare("SELECT id,slug,locale FROM ec_posts WHERE status='published' AND deleted_at IS NULL").all();
  const post = posts.find(item => item.locale === 'en') || posts[0];
  const other = posts.find(item => item.id !== post.id);
  const pendingId = ulid();
  const crossId = ulid();
  const insert = db.prepare(`INSERT INTO _emdash_comments
    (id,collection,content_id,author_name,author_email,body,status,created_at,updated_at)
    VALUES (?,'posts',?,'Fixture','fixture@example.com','hidden fixture',?,datetime('now'),datetime('now'))`);
  insert.run(pendingId, post.id, 'pending');
  insert.run(crossId, other.id, 'approved');
  await symlink(join(root, 'data', 'uploads'), join(directory, 'data', 'uploads'), 'junction');
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [join(root, 'dist', 'server', 'entry.mjs')], {
    cwd: directory, windowsHide: true,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), NODE_ENV: 'production',
      EMDASH_TURNSTILE_SECRET_KEY: '', BELARO_RFQ_NOTIFICATION_TO: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', data => { logs += data; });
  child.stderr.on('data', data => { logs += data; });
  let browser;
  try {
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(`${origin}/healthz`)).ok) break; } catch {}
      if (child.exitCode !== null) throw new Error(logs);
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    const native = `${origin}/_emdash/api/comments/posts/${post.id}`;
    const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-EmDash-Request': '1' };
    const submit = (body, parentId) => fetch(native, { method: 'POST', headers,
      body: JSON.stringify({ authorName: '层级测试', authorEmail: 'test@example.com', body, ...(parentId ? { parentId } : {}) }) });
    const ids = [];
    for (let depth = 0; depth < 4; depth++) {
      const res = await submit(`第 ${depth + 1} 层 <script>alert(1)</script>`, ids.at(-1));
      const body = await res.json();
      assert.equal(res.status, 201, JSON.stringify(body));
      assert.equal(body.data.status, 'approved');
      ids.push(body.data.id);
      const row = db.prepare('SELECT parent_id FROM _emdash_comments WHERE id=?').get(body.data.id);
      assert.equal(row.parent_id, depth ? ids[depth - 1] : null);
    }
    assert.equal((await submit('拒绝未审核父级', pendingId)).status, 400);
    assert.equal((await submit('拒绝跨文章父级', crossId)).status, 400);
    db.exec("UPDATE _emdash_collections SET comments_moderation='all' WHERE slug='posts'");
    const held = await submit('等待审核', ids[3]);
    const heldBody = await held.json();
    assert.equal(heldBody.data.status, 'pending');
    const visible = await (await fetch(`${origin}/api/blog/comments/${post.id}`)).json();
    assert.equal(visible.data.items.some(item => item.id === heldBody.data.id), false);
    db.exec("UPDATE _emdash_collections SET comments_moderation='none' WHERE slug='posts'");
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${origin}/post/${post.slug}/`);
      const deepest = page.locator(`#comment-${ids[3]}`);
      await deepest.locator('[data-vote="up"]:not([disabled])').waitFor();
      assert.equal(await page.locator('.bc-comment').count(), 4 + (width === 390 ? 1 : 0));
      assert.equal(await page.locator('script').filter({ hasText: 'alert(1)' }).count(), 0);
      assert.equal(await deepest.evaluate(el => el.style.getPropertyValue('--depth')), '3');
      await deepest.locator('[data-reply]').click();
      assert.equal(await page.locator('input[name="parentId"]').inputValue(), ids[3]);
      await page.locator('[data-cancel]').click();
      assert.equal(await page.locator('input[name="parentId"]').inputValue(), '');
      await deepest.locator('[data-vote="up"]').click();
      await page.waitForFunction(id => document.querySelector(`#comment-${id} [data-vote="up"]`)?.getAttribute('aria-pressed') === 'true', ids[3]);
      await deepest.locator('[data-vote="down"]').click();
      await page.waitForFunction(id => document.querySelector(`#comment-${id} [data-vote="down"]`)?.getAttribute('aria-pressed') === 'true', ids[3]);
      await page.reload();
      await page.waitForFunction(id => document.querySelector(`#comment-${id} [data-vote="down"]`)?.getAttribute('aria-pressed') === 'true', ids[3]);
      await deepest.locator('[data-vote="down"]').click();
      await page.waitForFunction(id => document.querySelector(`#comment-${id} [data-vote="down"]`)?.getAttribute('aria-pressed') === 'false', ids[3]);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({ path: join(directory, `comments-${width}.png`), fullPage: true });
      if (width === 1440) {
        await deepest.locator('[data-reply]').click();
        await page.locator('input[name="authorName"]').fill('浏览器测试');
        await page.locator('input[name="authorEmail"]').fill('browser@example.com');
        await page.locator('textarea[name="body"]').fill('第 5 层：浏览器真实提交');
        await page.locator('[data-form] button[type="submit"]').click();
        await page.locator('[data-form-status]').filter({ hasText: 'Comment published.' }).waitFor();
        await page.locator('.bc-body').filter({ hasText: '第 5 层：浏览器真实提交' }).waitFor();
        const fifth = db.prepare("SELECT parent_id FROM _emdash_comments WHERE body=?").get('第 5 层：浏览器真实提交');
        assert.equal(fifth.parent_id, ids[3]);
      }
    }
    const chinese = posts.find(item => item.locale === 'zh-cn');
    if (chinese) {
      await page.goto(`${origin}/zh-cn/post/${chinese.slug}/`);
      await page.getByRole('button', { name: '提交评论', exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
    assert.equal(source.prepare('SELECT COUNT(*) AS n FROM _emdash_comments').get().n, before, '主库被测试修改');
    console.log(`浏览器截图与隔离数据库：${directory}`);
  } catch (error) {
    console.error(logs.slice(-5000));
    throw error;
  } finally {
    if (browser) await browser.close();
    child.kill();
    await new Promise(resolve => child.exitCode !== null ? resolve() : child.once('exit', resolve));
    db.close();
    source.close();
  }
});
