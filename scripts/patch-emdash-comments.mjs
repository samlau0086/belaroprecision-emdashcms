import { readFile, writeFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../node_modules/emdash/', import.meta.url);
const marker = '// Belaro: preserve approved direct parent';
export function patchCommentSubmission(source) {
  if (source.includes(marker)) return source;
  const original = 'resolvedParentId = parent.parentId ?? parent.id;';
  if (source.split(original).length !== 2) throw new Error('EmDash 评论实现已变化，请重新审核多层回复补丁。');
  return source.replace(original, `${marker}
      if (parent.status !== "approved") return apiError("VALIDATION_ERROR", "Parent comment is not public", 400);
      resolvedParentId = parent.id;`);
}

export async function applyCommentPatch() {
  const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
  if (pkg.version !== '1.7.1') throw new Error(`评论补丁仅验证 EmDash 1.7.1，当前为 ${pkg.version}。`);
  const chunks = (await readdir(new URL('dist/', root))).filter(name => /^public-submission-.*\.mjs$/.test(name));
  if (chunks.length !== 1) throw new Error('无法唯一定位 EmDash 评论提交模块。');
  const files = ['src/comments/public-submission.ts', `dist/${chunks[0]}`];
  // 先全部校验，再写入，避免升级后只应用一半补丁。
  const changes = await Promise.all(files.map(async file => {
    const url = new URL(file, root);
    const source = await readFile(url, 'utf8');
    return { url, source, patched: patchCommentSubmission(source) };
  }));
  for (const change of changes) {
    if (change.source !== change.patched) await writeFile(change.url, change.patched);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await applyCommentPatch();
