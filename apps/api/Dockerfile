# Built from the repo root (the API bundles packages/shared): npm run deploy:api
FROM node:22-slim AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci -w @relay/api -w @relay/shared --ignore-scripts=false
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w @relay/api

FROM node:22-slim AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci -w @relay/api --omit=dev

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=deps /repo/node_modules node_modules
COPY --from=build /repo/apps/api/dist apps/api/dist
COPY apps/api/package.json apps/api/
COPY apps/api/drizzle apps/api/drizzle
USER node
CMD ["node", "--enable-source-maps", "apps/api/dist/server.js"]
