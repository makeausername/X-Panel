FROM node:24.15.0-bookworm-slim AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY landing landing
COPY frontend frontend
COPY shared shared
COPY admin admin
RUN npm run build
FROM golang:1.26.4-bookworm AS go
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY node node
COPY probe probe
COPY server server
COPY shared/agent shared/agent
RUN CGO_ENABLED=0 go build -tags=nomsgpack -o /out/ ./server ./node ./probe
FROM debian:bookworm-slim
WORKDIR /app
COPY --from=web /src/dist ./dist
COPY --from=go /out/ /usr/local/bin/
RUN mkdir -p /data /app/.local && chown 10001:10001 /data /app/.local
USER 10001
CMD ["server"]
