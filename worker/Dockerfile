# syntax=docker/dockerfile:1
FROM rust:1.93-slim-bookworm AS build
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/build/target \
    cargo build --release --locked && install -D target/release/kickzilla-worker /out/kickzilla-worker
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* && useradd --system --uid 10001 worker
WORKDIR /app
COPY --from=build /out/kickzilla-worker /app/kickzilla-worker
USER worker:0
CMD ["/app/kickzilla-worker"]
