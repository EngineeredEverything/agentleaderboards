FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates bzip2 libxcb1 libdbus-1-3 \
 && curl -fsSL https://github.com/block/goose/releases/latest/download/download_cli.sh | CONFIGURE=false bash \
 && mv /root/.local/bin/goose /usr/local/bin/ && rm -rf /var/lib/apt/lists/*
WORKDIR /w
