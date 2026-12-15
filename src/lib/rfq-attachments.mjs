import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

function checkedName(name) {
  if (typeof name !== 'string' || !/^[0-9a-f-]{36}\.(pdf|step|stp|iges|igs|x_t|dwg|dxf|zip)$/i.test(name)) {
    throw new Error('INVALID_ATTACHMENT_NAME');
  }
  return name;
}

export function localRfqAttachments() {
  const filePath = name => path.join(
    path.resolve(process.env.RFQ_PRIVATE_UPLOAD_DIR || './data/private-rfq'), checkedName(name),
  );
  return {
    kind: 'local',
    async put(name, bytes) {
      const target = filePath(name);
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await writeFile(target, bytes, { flag: 'wx', mode: 0o600 });
    },
    async get(name) { return new Uint8Array(await readFile(filePath(name))); },
    async delete(name) { await rm(filePath(name), { force: true }); },
  };
}

export function r2RfqAttachments(bucket) {
  const key = name => `rfq/${checkedName(name)}`;
  const binding = () => {
    if (!bucket || !['put', 'get', 'delete'].every(method => typeof bucket[method] === 'function')) {
      throw new Error('PRIVATE_FILES_BINDING_MISSING');
    }
    return bucket;
  };
  return {
    kind: 'r2',
    async put(name, bytes) {
      await binding().put(key(name), bytes, {
        httpMetadata: { contentType: 'application/octet-stream', cacheControl: 'private, no-store' },
      });
    },
    async get(name) {
      const object = await binding().get(key(name));
      if (!object) throw new Error('ATTACHMENT_NOT_FOUND');
      return new Uint8Array(await object.arrayBuffer());
    },
    async delete(name) { await binding().delete(key(name)); },
  };
}
