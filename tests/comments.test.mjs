import test from 'node:test';
import assert from 'node:assert/strict';
import { Kysely } from 'kysely';
import { createDialect } from 'emdash/db/sqlite';
import { commentTree } from '../src/lib/comment-tree.mjs';
import { listComments, setCommentVote, commentsEndpoint, voterHash } from '../src/lib/comments-server.mjs';
import { patchCommentSubmission } from '../scripts/patch-emdash-comments.mjs';

const id = n => String(n).padStart(26, '0');
export async function fixture() {
  const db = new Kysely({ dialect: createDialect({ url: ':memory:' }) });
  await db.schema.createTable('_emdash_collections').addColumn('slug', 'text', c => c.primaryKey())
    .addColumn('comments_enabled', 'integer').execute();
  await db.schema.createTable('ec_posts').addColumn('id', 'text', c => c.primaryKey())
    .addColumn('status', 'text').addColumn('deleted_at', 'text').execute();
  await db.schema.createTable('_emdash_comments').addColumn('id', 'text', c => c.primaryKey())
    .addColumn('collection', 'text').addColumn('content_id', 'text').addColumn('parent_id', 'text')
    .addColumn('status', 'text').addColumn('author_name', 'text').addColumn('author_email', 'text')
    .addColumn('body', 'text').addColumn('created_at', 'text').execute();
  await db.schema.createTable('_emdash_comment_reactions').addColumn('id', 'text', c => c.primaryKey())
    .addColumn('comment_id', 'text').addColumn('voter_hash', 'text').addColumn('reaction', 'text')
    .addColumn('created_at', 'text').addUniqueConstraint('unique_vote', ['comment_id', 'voter_hash', 'reaction']).execute();
  await db.schema.createTable('_emdash_rate_limits').addColumn('key', 'text').addColumn('window', 'text')
    .addColumn('count', 'integer').addPrimaryKeyConstraint('pk', ['key', 'window']).execute();
  await db.insertInto('_emdash_collections').values({ slug: 'posts', comments_enabled: 1 }).execute();
  await db.insertInto('ec_posts').values([{ id: id(1), status: 'published' }, { id: id(2), status: 'draft' }]).execute();
  await db.insertInto('_emdash_comments').values(Array.from({ length: 105 }, (_, i) => ({
    id: id(i + 10), collection: 'posts', content_id: id(1), parent_id: i ? id(i + 9) : null,
    status: i === 104 ? 'pending' : 'approved', author_name: '<script>用户</script>',
    author_email: 'private@example.com', body: '正文 <img src=x onerror=alert(1)>', created_at: '2026-12-14T00:00:00Z',
  }))).execute();
  return db;
}

test('递归树保留多层回复，孤儿及历史环安全展示', () => {
  const tree = commentTree([{ id: 'a' }, { id: 'b', parentId: 'a' }, { id: 'c', parentId: 'b' }, { id: 'd', parentId: 'c' }]);
  assert.equal(tree[0].children[0].children[0].children[0].id, 'd');
  assert.equal(commentTree([{ id: 'a', parentId: 'missing' }]).length, 1);
  assert.equal(commentTree([{ id: 'a', parentId: 'b' }, { id: 'b', parentId: 'a' }]).length, 2);
});

test('版本补丁保留直接父级、拒绝未审核父级且重复执行无副作用', () => {
  const source = 'resolvedParentId = parent.parentId ?? parent.id;';
  const patched = patchCommentSubmission(source);
  assert.match(patched, /parent.status !== "approved"/);
  assert.match(patched, /resolvedParentId = parent.id;/);
  assert.equal(patchCommentSubmission(patched), patched);
  assert.throws(() => patchCommentSubmission('new incompatible version'));
});

test('评论分页、公开字段、投票切换撤回和浏览器隔离', async () => {
  const db = await fixture();
  try {
    const first = await listComments(db, id(1), 'viewer');
    assert.equal(first.total, 104);
    assert.equal(first.items.length, 100);
    assert.equal(first.items[2].parentId, id(11));
    assert.equal(JSON.stringify(first).includes('private@example.com'), false);
    const second = await listComments(db, id(1), 'viewer', { after: first.next });
    assert.equal(second.items.length, 4);
    assert.equal(second.next, null);
    assert.equal((await setCommentVote(db, id(1), id(10), 'viewer', 'up')).up, 1);
    assert.equal((await setCommentVote(db, id(1), id(10), 'viewer', 'up')).up, 1);
    const down = await setCommentVote(db, id(1), id(10), 'viewer', 'down');
    assert.equal(down.up, 0); assert.equal(down.down, 1);
    await setCommentVote(db, id(1), id(10), 'other', 'up');
    const clear = await setCommentVote(db, id(1), id(10), 'viewer', 'clear');
    assert.equal(clear.up, 1); assert.equal(clear.down, 0);
    assert.equal((await listComments(db, id(1), 'other')).items[0].vote, 'up');
    assert.equal((await listComments(db, id(1), 'viewer')).items[0].vote, null);
    await assert.rejects(setCommentVote(db, id(1), id(114), 'viewer', 'up'), { status: 404 });
    await assert.rejects(setCommentVote(db, id(2), id(10), 'viewer', 'up'), { status: 404 });
    await assert.rejects(setCommentVote(db, id(1), id(10), 'viewer', 'like'), { status: 400 });
    await db.updateTable('_emdash_collections').set({ comments_enabled: 0 }).execute();
    await assert.rejects(listComments(db, id(1), 'viewer'), { status: 403 });
  } finally { await db.destroy(); }
});

test('投票计数包含撤回请求，超过速率上限不改变票数', async () => {
  const db = await fixture();
  try {
    for (let i = 0; i < 60; i++) await setCommentVote(db, id(1), id(10), 'spam', 'clear');
    assert.deepEqual(await setCommentVote(db, id(1), id(10), 'spam', 'up'), { limited: true });
    assert.equal((await listComments(db, id(1), 'spam')).items[0].up, 0);
  } finally { await db.destroy(); }
});

test('并发设置投票仍保证同一浏览器互斥、其他浏览器独立', async () => {
  const db = await fixture();
  try {
    await Promise.all(Array.from({ length: 12 }, (_, i) =>
      setCommentVote(db, id(1), id(10), 'same', i % 2 ? 'down' : 'up')));
    const rows = await db.selectFrom('_emdash_comment_reactions').selectAll().execute();
    assert.equal(rows.length, 1);
    await Promise.all(Array.from({ length: 10 }, (_, i) =>
      setCommentVote(db, id(1), id(10), `different-${i}`, 'up')));
    const item = (await listComments(db, id(1), 'same')).items[0];
    assert.equal(item.up + item.down, 11);
  } finally { await db.destroy(); }
});

test('HTTP 适配校验 Origin、请求标记、正文上限与匿名 Cookie', async () => {
  const db = await fixture();
  try {
    let stored;
    const cookies = { get: () => stored ? { value: stored } : undefined, set: (_key, value, options) => {
      stored = value;
      assert.equal(options.httpOnly, true);
      assert.equal(options.sameSite, 'lax');
    } };
    const call = (method, body, headers = {}) => {
      const url = new URL(`http://localhost/api/blog/comments/${id(1)}`);
      return commentsEndpoint({ request: new Request(url, { method, ...(method === 'POST' ? { body } : {}), headers }),
        url, params: { contentId: id(1) }, cookies }, db);
    };
    const get = await call('GET');
    assert.equal(get.status, 200);
    assert.equal(get.headers.get('cache-control'), 'private, no-store');
    const headers = { origin: 'http://localhost', 'x-emdash-request': '1', 'content-type': 'application/json' };
    assert.equal((await call('POST', '{}')).status, 403);
    assert.equal((await call('POST', '{}', { ...headers, origin: 'https://evil.example' })).status, 403);
    assert.equal((await call('POST', 'a'.repeat(1025), headers)).status, 413);
    assert.equal((await call('POST', 'oops', headers)).status, 400);
    assert.equal((await call('POST', JSON.stringify({ commentId: id(10), direction: 'up' }), headers)).status, 200);
    assert.equal((await listComments(db, id(1), voterHash(stored))).items[0].vote, 'up');
  } finally { await db.destroy(); }
});
