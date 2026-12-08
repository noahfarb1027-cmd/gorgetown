# Build from repo root: fly deploy --config server/fly.toml --dockerfile server/Dockerfile .
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci -w server --include-workspace-root=false
COPY shared shared
COPY server server
COPY client/public/campus/trivia.json client/public/campus/trivia.json
# building footprints: where a "tp" may land (server/src/guard.ts)
COPY client/public/campus/buildings2.json client/public/campus/buildings2.json
RUN npm -w server run build
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["node", "server/dist/server/src/index.js"]
