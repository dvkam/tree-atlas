# Image with the two backend binaries: tree-atlas-server (default) and tree-atlas-import.
#
# - The static site is not in this image; it is still built by CI and served from GitHub Pages.
# - Release data is not baked in. The one-shot import service mounts public/data read-only
#   (docker-compose.yml); the server only needs PostgreSQL.
# - Builder and runtime are both Debian 13 (trixie), so the glibc the binaries link against is
#   the one they run on. Both base images are multi-architecture (amd64 and arm64).
# - Digests pinned 2026-12-15. Update tag and digest together.

FROM rust:1.100.1-slim-trixie@sha256:391b75c3f92c9be38199a8c5b93a4e05394f1b33e288aac99f327706f918a578 AS build
# Use the image's toolchain as is; rust-toolchain.toml would otherwise fetch extra components.
ENV RUSTUP_TOOLCHAIN=1.100.1 CARGO_TERM_COLOR=never
WORKDIR /src/backend
COPY backend/Cargo.toml backend/Cargo.lock backend/rust-toolchain.toml ./
COPY backend/sql ./sql
COPY backend/src ./src
RUN cargo build --locked --release \
 && install -m 0755 target/release/tree-atlas-server target/release/tree-atlas-import /usr/local/bin/

FROM debian:trixie-20261123-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0
COPY --from=build /usr/local/bin/tree-atlas-server /usr/local/bin/tree-atlas-import /usr/local/bin/
# An unprivileged user without a home directory or shell.
USER 10001:10001
ENV BIND_ADDR=0.0.0.0:8080 LOG_FORMAT=json
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s \
  CMD ["tree-atlas-server", "--healthcheck", "--bind-addr", "127.0.0.1:8080"]
ENTRYPOINT ["tree-atlas-server"]
