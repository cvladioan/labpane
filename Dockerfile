# syntax=docker/dockerfile:1
FROM node:22-slim AS build
WORKDIR /src
COPY web/package.json web/package-lock.json web/
RUN cd web && npm ci --no-audit --no-fund
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --no-audit --no-fund
COPY web web
COPY server server
RUN cd web && npx vite build && cd ../server && npx tsc \
 && npm prune --omit=dev --no-audit --no-fund \
 && rm -rf node_modules/@anthropic-ai/claude-agent-sdk-linux-*-musl

FROM node:22-slim
ENV NODE_ENV=production \
    PORT=3100 \
    LABPANE_DATA=/data \
    LABPANE_WEB=/app/web \
    LABPANE_CONTENT=/app/content \
    CLAUDE_CONFIG_DIR=/data/claude
WORKDIR /app
COPY --from=build /src/server/node_modules node_modules
COPY --from=build /src/server/dist dist
COPY --from=build /src/server/package.json package.json
COPY --from=build /src/web/dist web
COPY server/content content
# `claude` on PATH for the one-time /login (uses CLAUDE_CONFIG_DIR, kept in the data volume).
RUN ln -s /app/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude /usr/local/bin/claude \
 && printf '#!/bin/sh\nexec node --disable-warning=ExperimentalWarning /app/dist/passwd.js\n' > /usr/local/bin/labpane-passwd \
 && chmod 755 /usr/local/bin/labpane-passwd \
 && mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:3100/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "dist/index.js"]
