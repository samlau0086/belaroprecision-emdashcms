import type { APIRoute } from 'astro';
import { getDb } from 'emdash/runtime';
import { commentsEndpoint } from '../../../../lib/comments-server.mjs';

export const prerender = false;
export const GET: APIRoute = async context => commentsEndpoint(context, await getDb());
export const POST: APIRoute = GET;
