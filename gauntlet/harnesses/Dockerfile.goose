# The script honours GOOSE_VERSION; check "goose --version" in the build log. Goose 1.64.0 passed the 2026-12-31 free smoke run. Python is there so it can run the tests.
FROM debian:bookworm-slim
ARG GOOSE_VERSION=v1.64.0
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates bzip2 python3 libxcb1 libdbus-1-3 \
 && curl -fsSL https://github.com/block/goose/releases/latest/download/download_cli.sh \
    | CONFIGURE=false GOOSE_VERSION=${GOOSE_VERSION} bash \
 && mv /root/.local/bin/goose /usr/local/bin/ && rm -rf /var/lib/apt/lists/* \
 && goose --version
WORKDIR /w
