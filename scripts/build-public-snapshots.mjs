import { mkdir, mkdtemp, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { parseHTML } from 'linkedom';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { getPlatformProxy, unstable_dev } from 'wrangler';
import { siteBusinessPaths, chinesePath } from '../src/lib/site-paths.mjs';
import { publicPath, snapshotPrefix } from '../src/lib/public-snapshots.mjs';
import { localizedBlogPath } from '../src/lib/blog-i18n.mjs';
import { buildSitemap, sitemapUrl } from './public-sitemap.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const exec = promisify(execFile);

async function wrangler(args) {
  try {
    return (await exec(process.execPath, [join(root, 'node_modules/wrangler/bin/wrangler.js'), ...args], {
      cwd: root, maxBuffer: 32 * 1024 * 1024, timeout: 180000,
      env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' },
    })).stdout;
  } catch (error) {
    // 导出输出含临时签名下载地址，不将完整 stdout/stderr 写到日志。
    throw new Error(`Cloudflare 数据副本准备失败（${args[1]}，退出码 ${error.code ?? 'unknown'}），请检查 D1 权限与连接`);
  }
}

async function restoreLocalDatabase(configPath, persistTo, schemaSql, dataSql, virtualTables) {
  const source = new DatabaseSync(':memory:');
  let proxy;
  try {
    source.exec(schemaSql);
    for (const table of virtualTables) source.exec(table.sql);
    source.exec(dataSql);
    proxy = await getPlatformProxy({
      configPath, remoteBindings: false, persist: { path: join(persistTo, 'v3') },
    });
    const db = proxy.env.DB;
    const tables = source.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
      .all().filter(table => !virtualTables.some(virtual => table.name === virtual.name || table.name.startsWith(`${virtual.name}_`)));
    const quoted = name => `"${name.replaceAll('"', '""')}"`;
    const statements = [db.prepare('PRAGMA defer_foreign_keys=ON')];
    for (const table of tables) statements.push(db.prepare(table.sql));
    for (const table of tables) {
      const columns = source.prepare('SELECT name FROM pragma_table_xinfo(?) WHERE hidden=0').all(table.name).map(column => column.name);
      const sql = `INSERT INTO ${quoted(table.name)} (${columns.map(quoted).join(',')}) VALUES (${columns.map(() => '?').join(',')})`;
      for (const row of source.prepare(`SELECT * FROM ${quoted(table.name)}`).all()) {
        statements.push(db.prepare(sql).bind(...columns.map(column =>
          row[column] instanceof Uint8Array ? Array.from(row[column]) : row[column])));
      }
    }
    for (const index of source.prepare("SELECT sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL").all()) {
      statements.push(db.prepare(index.sql));
    }
    // 参数化恢复避免把整张表的导出 INSERT 交给 D1，绕开 SQL 语句长度限制。
    await db.batch(statements);
    const expected = source.prepare('SELECT count(*) AS total FROM ec_posts').get().total;
    const actual = await db.prepare('SELECT count(*) AS total FROM ec_posts').first();
    if (actual.total !== expected) throw new Error('本机副本文章数量校验失败');
    return source.prepare('SELECT * FROM ec_posts').all()
      .filter(post => post.status === 'published' && !post.deleted_at && post.slug)
      .map(post => localizedBlogPath('post', post.slug, post.language === 'zh-cn' ? 'zh-cn' : 'en-us'));
  } finally {
    source.close();
    await proxy?.dispose();
  }
}

async function createRenderer(config, configPath) {
  await mkdir(join(root, 'data'), { recursive: true });
  const temporary = await mkdtemp(join(root, 'data/.snapshot-build-'));
  let worker;
  try {
    const json = await wrangler(['d1', 'execute', 'DB', '--config', configPath, '--remote', '--json',
      '--command', "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"]);
    const schema = JSON.parse(json)[0].results;
    const virtual = schema.filter(table => /^CREATE VIRTUAL/i.test(table.sql)).map(table => table.name);
    // D1 不支持导出 FTS 虚拟表；这些是派生搜索索引，公开页面渲染不依赖它们。
    const tables = schema.filter(table => !virtual.some(name => table.name === name || table.name.startsWith(`${name}_`)));
    if (!tables.some(table => table.name === 'ec_posts') || !tables.some(table => table.name === 'ec_site_sections')) {
      throw new Error('线上 D1 缺少业务表，停止生成');
    }
    const dump = join(temporary, 'source.sql');
    const schemaDump = join(temporary, 'schema.sql');
    console.log('读取线上 D1 内容副本，临时文件保存在 Git 忽略目录');
    await wrangler(['d1', 'export', 'DB', '--config', configPath, '--remote', '--no-data', '--output', schemaDump,
      ...tables.flatMap(table => ['--table', table.name])]);
    // 迁移包索引和二进制包不是页面数据，其超长 INSERT 超过 D1 本机导入的语句上限。
    const contentTables = tables.filter(table => !table.name.startsWith('_emdash_transfer_') && table.name !== 'audit_logs');
    await wrangler(['d1', 'export', 'DB', '--config', configPath, '--remote', '--no-schema', '--output', dump,
      ...contentTables.flatMap(table => ['--table', table.name])]);
    const sourceSha256 = createHash('sha256').update(await readFile(schemaDump)).update(await readFile(dump)).digest('hex');
    const sourceCapturedAt = new Date().toISOString();
    const localConfig = {
      ...config, main: resolve(dirname(configPath), config.main),
      assets: { ...config.assets, directory: resolve(dirname(configPath), config.assets.directory) },
      d1_databases: config.d1_databases.map(binding => ({ ...binding, remote: false })),
      r2_buckets: config.r2_buckets.map(binding => ({ ...binding, remote: false })),
      vars: { ...config.vars, BELARO_SNAPSHOT_BUILD: 'true' },
    };
    const localPath = join(temporary, 'wrangler.json');
    const persistTo = join(temporary, 'state');
    await writeFile(localPath, JSON.stringify(localConfig));
    const postPaths = await restoreLocalDatabase(localPath, persistTo, await readFile(schemaDump, 'utf8'), await readFile(dump, 'utf8'),
      schema.filter(table => virtual.includes(table.name)));
    worker = await unstable_dev(localConfig.main, {
      config: localPath, local: true, persistTo, port: 0, inspect: false, logLevel: 'error',
      experimental: { disableExperimentalWarning: true, watch: false },
    });
    return {
      fetch: worker.fetch,
      sourceSha256,
      sourceCapturedAt,
      postPaths,
      async dispose() {
        await worker.stop();
        await rm(temporary, { recursive: true, force: true });
      },
    };
  } catch (error) {
    if (worker) await worker.stop();
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
}

export function validateSnapshot(html, response, path) {
  if (response.status !== 200 || !response.headers.get('content-type')?.includes('text/html')) {
    throw new Error(`${path} 未返回正常 HTML（${response.status}）`);
  }
  if (response.headers.has('set-cookie') || response.headers.get('x-belaro-render') === 'snapshot') {
    throw new Error(`${path} 返回了会话或旧快照，停止生成`);
  }
  const { document } = parseHTML(html);
  if (!document.querySelector('main') || !document.querySelector('title')?.textContent.trim()) {
    throw new Error(`${path} 缺少公开正文`);
  }
  if (document.querySelector('[data-emdash-toolbar], [data-user-email]:not([data-user-email=""]), [data-user-name]:not([data-user-name=""])') ||
      html.includes('/@vite/client') || html.includes('<!-- EmDash Toolbar -->')) {
    throw new Error(`${path} 混入了登录信息或开发资源`);
  }
  for (const element of document.querySelectorAll('[src], [href]')) {
    if (/https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i.test(element.getAttribute('src') || element.getAttribute('href') || '')) {
      throw new Error(`${path} 包含本机资源地址`);
    }
  }
  return document;
}

export function discoverPublicLinks(document, site) {
  const links = new Set();
  for (const element of document.querySelectorAll('a[href], link[rel="alternate"][href]')) {
    const url = new URL(element.getAttribute('href'), site);
    if (url.origin !== new URL(site).origin || url.search) continue;
    const path = publicPath(url.pathname);
    if (path && /^(?:\/zh-cn)?\/(?:post|category)\/[^/]+\/$/u.test(path)) links.add(path);
  }
  return links;
}

export async function buildPublicSnapshots() {
  const configPath = join(root, 'dist/server/wrangler.json');
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  if (!config.d1_databases?.some(db => db.binding === 'DB' && db.remote === true && db.database_id)) {
    throw new Error('必须使用绑定线上 D1 的 Cloudflare 构建，拒绝读取本机旧数据库');
  }
  const site = config.vars?.EMDASH_SITE_URL;
  if (!site || new URL(site).protocol !== 'https:') throw new Error('构建配置缺少正式 HTTPS EMDASH_SITE_URL');
  const output = resolve(dirname(configPath), config.assets.directory);
  if (output !== join(root, 'dist/client')) throw new Error('资源目录必须是项目的 dist/client，停止文件操作');
  const target = join(output, snapshotPrefix.slice(1));
  const stage = join(output, '.snapshot-stage');
  const previous = join(output, '.snapshot-previous');
  // 删除范围固定在本次构建的 client 目录，不接受外部路径。
  await rm(stage, { recursive: true, force: true });
  await mkdir(stage, { recursive: true });
  console.log('启动本机生产渲染器，使用线上 D1 的最新内容副本');
  let worker;
  const pages = new Set([...siteBusinessPaths, ...siteBusinessPaths.map(chinesePath), '/blog/', '/zh-cn/blog/']);
  const receipts = [];
  const sitemapUrls = [];
  const requestPage = path => worker.fetch(new URL(path, site).href, {
    redirect: 'manual',
    headers: { 'X-Forwarded-Host': new URL(site).host, 'X-Forwarded-Proto': 'https' },
    signal: AbortSignal.timeout(120000),
  });
  try {
    worker = await createRenderer(config, configPath);
    // CMS 未配置 url_pattern，使用站点自己的路由函数，且不受列表 100 条上限影响。
    for (const path of worker.postPaths) pages.add(publicPath(path));
    for (const path of pages) {
      const response = await requestPage(path);
      const html = await response.text();
      const document = validateSnapshot(html, response, path);
      const canonical = sitemapUrl(document, response, path, site);
      if (canonical) sitemapUrls.push(canonical);
      for (const element of document.querySelectorAll('script[src], link[rel="stylesheet"][href]')) {
        const url = new URL(element.getAttribute('src') || element.getAttribute('href'), site);
        if (url.origin === new URL(site).origin && url.pathname.startsWith('/_astro/')) {
          await readFile(join(output, decodeURIComponent(url.pathname.slice(1))));
        }
      }
      for (const link of discoverPublicLinks(document, site)) pages.add(link);
      const relative = path === '/' ? 'index.html' : `${path.slice(1, -1)}.html`;
      const destination = join(stage, relative);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, html);
      receipts.push({ path, sha256: createHash('sha256').update(html).digest('hex') });
      console.log(`已生成 ${receipts.length}：${path}`);
      if (pages.size > 10000) throw new Error('页面数量异常，停止生成');
    }
    const sitemap = buildSitemap(sitemapUrls, site);
    await writeFile(join(stage, 'sitemap.xml'), sitemap.xml, 'utf8');
    await writeFile(join(stage, 'manifest.json'), JSON.stringify({
      generatedAt: new Date().toISOString(), site,
      database: config.d1_databases.find(db => db.binding === 'DB').database_id,
      sourceCapturedAt: worker.sourceCapturedAt,
      sourceSha256: worker.sourceSha256,
      sitemap: { path: '/sitemap.xml', urlCount: sitemap.urlCount, sha256: createHash('sha256').update(sitemap.xml).digest('hex') },
      pages: receipts,
    }, null, 2));
    // Windows 上先关闭静态资源监听器，释放目录句柄后再切换完整快照。
    await worker.dispose();
    worker = undefined;
    await rm(previous, { recursive: true, force: true });
    let hadPrevious = false;
    try { await rename(target, previous); hadPrevious = true; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    let installed = false;
    try {
      await rename(stage, target);
      installed = true;
      await rename(join(target, 'sitemap.xml'), join(output, 'sitemap.xml'));
    } catch (error) {
      if (installed) await rename(target, stage);
      if (hadPrevious) await rename(previous, target);
      throw error;
    }
    await rm(previous, { recursive: true, force: true });
    console.log(`公开快照生成完成：${receipts.length} 页，站点地图 ${sitemap.urlCount} 个 URL；尚未部署`);
  } finally {
    await worker?.dispose();
    await rm(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildPublicSnapshots().catch(error => { console.error(error.message); process.exitCode = 1; });
}
