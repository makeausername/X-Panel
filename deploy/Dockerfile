FROM node:24.15.0-bookworm-slim@sha256:4e6b70dd6cbfc88c8157ba19aa3d9f9cce6ba4703576d55459e45efcbc9c5f5d AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY deploy/site-build.mjs ./deploy/
COPY landing landing
COPY frontend frontend
COPY shared shared
COPY admin admin
RUN npm run build && test -s dist/site/index.html
FROM golang:1.26.12-bookworm@sha256:d82c8c8dab5c865232fec0667bc1d1e7796800739ec1cac0c9ba88dd744adeb0 AS go
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download && go mod verify
COPY deploy/stage/vault deploy/stage/vault
COPY node node
COPY probe probe
COPY server server
COPY shared/agent shared/agent
RUN mkdir -p /out /data && CGO_ENABLED=0 go build -mod=readonly -trimpath -tags=nomsgpack -o /out/ ./server ./node ./probe ./deploy/stage/vault
FROM scratch
ENV PATH=/usr/local/bin
COPY --from=go /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=go --chown=10001:10001 /data /data
WORKDIR /app
COPY --from=web /src/dist ./dist
COPY --from=go /out/ /usr/local/bin/
USER 10001:10001
CMD ["server"]
