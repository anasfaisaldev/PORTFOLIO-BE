FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY client/package*.json ./client/
COPY server/package*.json ./server/
RUN npm --prefix client ci && npm --prefix server ci
COPY client/ ./client/
COPY server/ ./server/
RUN npm --prefix client run build && npm --prefix server run build

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=builder /app/server/dist ./dist
COPY --from=builder /app/client/dist ../client/dist
USER node
EXPOSE 4000
CMD ["node", "dist/index.js"]
