import { env } from 'cloudflare:workers';
import { r2RfqAttachments } from '../../src/lib/rfq-attachments.mjs';

// 仅由本机集成测试启动，不加入生产构建，不使用线上 D1/R2。
export default {
  async fetch(request) {
    const storage = r2RfqAttachments(env.PRIVATE_FILES);
    const file = (await request.formData()).get('attachment');
    const name = `${crypto.randomUUID()}.pdf`;
    await storage.put(name, new Uint8Array(await file.arrayBuffer()));
    try {
      const bytes = [...await storage.get(name)];
      const object = await env.PRIVATE_FILES.get(`rfq/${name}`);
      return Response.json({
        storage: storage.kind, originalName: file.name, bytes,
        cacheControl: object.httpMetadata.cacheControl,
      });
    } finally {
      await storage.delete(name);
    }
  },
};
