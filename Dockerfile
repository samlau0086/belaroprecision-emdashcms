FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts/patch-emdash-comments.mjs ./scripts/patch-emdash-comments.mjs
RUN npm ci --include=optional --no-audit --no-fund
COPY . .
ARG PUBLIC_TURNSTILE_SITE_KEY
ARG PUBLIC_LIVECHAT_ENABLED
ARG PUBLIC_LIVECHAT_SCRIPT_URL
ARG PUBLIC_LIVECHAT_CHANNEL_ID
ENV PUBLIC_TURNSTILE_SITE_KEY=$PUBLIC_TURNSTILE_SITE_KEY \
    PUBLIC_LIVECHAT_ENABLED=$PUBLIC_LIVECHAT_ENABLED \
    PUBLIC_LIVECHAT_SCRIPT_URL=$PUBLIC_LIVECHAT_SCRIPT_URL \
    PUBLIC_LIVECHAT_CHANNEL_ID=$PUBLIC_LIVECHAT_CHANNEL_ID
# EmDash 将数据库描述写入构建产物，生产路径必须在构建时明确固定。
ENV ASTRO_TELEMETRY_DISABLED=1 EMDASH_DATABASE_URL=file:/app/data/emdash.db
RUN node --test tests/rfq-emdash.test.mjs tests/blog-utils.test.mjs && npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV HOST=0.0.0.0 PORT=3000 NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json
# SSR 产物仍引用外部包，保留 Linux 构建阶段安装的依赖及原生模块。
COPY --from=build /app/node_modules ./node_modules
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:3000/healthz || exit 1
CMD ["node", "./dist/server/entry.mjs"]
