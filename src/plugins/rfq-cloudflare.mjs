import { env } from 'cloudflare:workers';
import { r2RfqAttachments } from '../lib/rfq-attachments.mjs';
import { createPlugin as createRfqPlugin } from './rfq.mjs';

export function createPlugin() {
  return createRfqPlugin(r2RfqAttachments(env.PRIVATE_FILES));
}
