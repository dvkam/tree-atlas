# Multi-stage portable build (linux/amd64 and linux/arm64)
FROM node:26-slim AS frontend
WORKDIR /app
RUN npm install -g pnpm@11
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json vite.config.ts index.html ./
COPY scripts/check-data-budget.mjs ./scripts/check-data-budget.mjs
COPY src ./src
RUN pnpm install --frozen-lockfile && pnpm exec tsc --noEmit && pnpm exec vite build

FROM rust:1.100-slim AS backend
WORKDIR /app/backend
COPY backend/Cargo.toml backend/Cargo.lock* ./
COPY backend/src ./src
COPY backend/sql ./sql
RUN cargo build --release --bin tree-atlas-server --bin tree-atlas-import

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10001 --create-home app
WORKDIR /app
COPY --from=backend /app/backend/target/release/tree-atlas-server /usr/local/bin/tree-atlas-server
COPY --from=backend /app/backend/target/release/tree-atlas-import /usr/local/bin/tree-atlas-import
COPY --from=backend /app/backend/sql /app/sql
COPY --from=frontend /app/dist /app/dist
USER app
ENV BIND_ADDR=0.0.0.0:8080 STATIC_DIR=/app/dist
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/tree-atlas-server"]
