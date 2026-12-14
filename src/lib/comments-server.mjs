import { createHash, randomUUID } from 'node:crypto';

export class CommentError extends Error {
  constructor(status, code) { super(code); this.status = status; }
}

export function voterHash(identity) {
  return createHash('sha256').update(`belaro-comment-v1:${identity}`).digest('hex');
}

async function assertPublicPost(db, contentId) {
  const settings = await db.selectFrom('_emdash_collections').select('comments_enabled')
    .where('slug', '=', 'posts').executeTakeFirst();
  if (!settings?.comments_enabled) throw new CommentError(403, 'COMMENTS_DISABLED');
  const post = await db.selectFrom('ec_posts').select('id').where('id', '=', contentId)
    .where('status', '=', 'published').where('deleted_at', 'is', null).executeTakeFirst();
  if (!post) throw new CommentError(404, 'NOT_FOUND');
}

function publicComments(db, contentId) {
  return db.selectFrom('_emdash_comments').where('collection', '=', 'posts')
    .where('content_id', '=', contentId).where('status', '=', 'approved');
}

export async function listComments(db, contentId, hash, { after, commentId } = {}) {
  await assertPublicPost(db, contentId);
  let query = publicComments(db, contentId).select([
    'id', 'parent_id as parentId', 'author_name as authorName', 'body', 'created_at as createdAt',
  ]).orderBy('id', 'asc');
  if (after) query = query.where('id', '>', after);
  if (commentId) query = query.where('id', '=', commentId);
  const rows = await query.limit(101).execute();
  const more = rows.length > 100;
  const items = rows.slice(0, 100).map(row => ({ ...row, up: 0, down: 0, vote: null }));
  if (items.length) {
    const ids = items.map(item => item.id);
    const counts = await db.selectFrom('_emdash_comment_reactions')
      .select(['comment_id', 'reaction', db.fn.countAll().as('count')])
      .where('comment_id', 'in', ids).where('reaction', 'in', ['up', 'down'])
      .groupBy(['comment_id', 'reaction']).execute();
    const votes = hash ? await db.selectFrom('_emdash_comment_reactions').select(['comment_id', 'reaction'])
      .where('comment_id', 'in', ids).where('voter_hash', '=', hash)
      .where('reaction', 'in', ['up', 'down']).execute() : [];
    const byId = new Map(items.map(item => [item.id, item]));
    for (const count of counts) byId.get(count.comment_id)[count.reaction] = Number(count.count);
    for (const vote of votes) byId.get(vote.comment_id).vote = vote.reaction;
  }
  const total = await publicComments(db, contentId).select(db.fn.countAll().as('total')).executeTakeFirst();
  return { items, total: Number(total.total), next: more ? items.at(-1).id : null };
}

export async function setCommentVote(db, contentId, commentId, hash, direction, now = new Date()) {
  if (!['up', 'down', 'clear'].includes(direction)) throw new CommentError(400, 'INVALID_VOTE');
  return db.transaction().execute(async trx => {
    // 首条写入取得 SQLite 写锁；计数包含取消和重复请求，防止切换绕过限流。
    const window = new Date(Math.floor(now.getTime() / 600000) * 600000).toISOString();
    const rate = await trx.insertInto('_emdash_rate_limits')
      .values({ key: `belaro-vote:${hash}`, window, count: 1 })
      .onConflict(oc => oc.columns(['key', 'window']).doUpdateSet(eb => ({ count: eb('count', '+', 1) })))
      .returning('count').executeTakeFirstOrThrow();
    if (Number(rate.count) > 60) return { limited: true };
    await assertPublicPost(trx, contentId);
    const target = await publicComments(trx, contentId).select('id')
      .where('id', '=', commentId).executeTakeFirst();
    if (!target) throw new CommentError(404, 'NOT_FOUND');
    await trx.deleteFrom('_emdash_comment_reactions').where('comment_id', '=', commentId)
      .where('voter_hash', '=', hash).where('reaction', 'in', ['up', 'down']).execute();
    if (direction !== 'clear') {
      await trx.insertInto('_emdash_comment_reactions').values({
        id: randomUUID(), comment_id: commentId, voter_hash: hash, reaction: direction,
        created_at: now.toISOString(),
      }).execute();
    }
    const counts = await trx.selectFrom('_emdash_comment_reactions')
      .select(['reaction', trx.fn.countAll().as('count')]).where('comment_id', '=', commentId)
      .where('reaction', 'in', ['up', 'down']).groupBy('reaction').execute();
    const result = { id: commentId, up: 0, down: 0, vote: direction === 'clear' ? null : direction };
    for (const count of counts) result[count.reaction] = Number(count.count);
    // 只清理本功能过期的限流桶。
    await trx.deleteFrom('_emdash_rate_limits').where('key', 'like', 'belaro-vote:%')
      .where('window', '<', new Date(now.getTime() - 86400000).toISOString()).execute();
    return result;
  });
}

export async function commentsEndpoint({ request, url, cookies, params }, db) {
  const json = (body, status = 200) => Response.json(body, {
    status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie', ...(status === 429 ? { 'Retry-After': '600' } : {}) },
  });
  try {
    if (!/^[0-9A-Z]{26}$/.test(params.contentId || '')) throw new CommentError(400, 'INVALID_CONTENT');
    if (request.method === 'POST' && (
      request.headers.get('origin') !== url.origin ||
      request.headers.get('x-emdash-request') !== '1' ||
      request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json'
    )) throw new CommentError(403, 'INVALID_REQUEST');
    let identity = cookies.get('belaro-comment-voter')?.value;
    if (!/^[0-9a-f-]{36}$/.test(identity || '')) {
      identity = randomUUID();
      cookies.set('belaro-comment-voter', identity, {
        path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: 31536000,
      });
    }
    const hash = voterHash(identity);
    if (request.method === 'GET') {
      const after = url.searchParams.get('after') || undefined;
      const commentId = url.searchParams.get('commentId') || undefined;
      for (const id of [after, commentId]) if (id && !/^[0-9A-Z]{26}$/.test(id)) throw new CommentError(400, 'INVALID_CURSOR');
      return json({ data: await listComments(db, params.contentId, hash, { after, commentId }) });
    }
    // 流式限制实际字节数，不依赖可伪造的 Content-Length。
    const reader = request.body?.getReader();
    if (!reader) throw new CommentError(400, 'INVALID_BODY');
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 1024) { await reader.cancel(); throw new CommentError(413, 'BODY_TOO_LARGE'); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { throw new CommentError(400, 'INVALID_BODY'); }
    if (!body || !/^[0-9A-Z]{26}$/.test(body.commentId || '')) throw new CommentError(400, 'INVALID_COMMENT');
    const result = await setCommentVote(db, params.contentId, body.commentId, hash, body.direction);
    return result.limited ? json({ error: { code: 'RATE_LIMITED' } }, 429) : json({ data: result });
  } catch (error) {
    if (error instanceof CommentError) return json({ error: { code: error.message } }, error.status);
    console.error('[comments] 评论接口执行失败');
    return json({ error: { code: 'INTERNAL_ERROR' } }, 500);
  }
}
