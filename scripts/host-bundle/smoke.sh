#!/usr/bin/env bash
# Starts a Core bundle for linux-x64 as a plain user on Debian 11 without a network: smoke.sh <archive>
set -euo pipefail
archive=$(realpath "$1")
docker run --rm -i --network none --user 1234:1234 --read-only --tmpfs /tmp:exec,size=2g \
  -v "$archive:/bundle.tar.gz:ro" debian:11-slim sh -s <<'EOF'
set -eu
export HOME=/tmp/home
mkdir "$HOME"
cd "$HOME"
tar -xzf /bundle.tar.gz
bin/koda-core version
bin/koda-core info --data-dir "$HOME/data" 2>"$HOME/log" || { cat "$HOME/log"; exit 1; }
bin/node -e "
  const Database = require('./app/node_modules/better-sqlite3');
  const pty = require('./app/node_modules/node-pty');
  new Database(':memory:').prepare('select 1').get();
  pty.spawn('/bin/sh', ['-c', 'exit 7'], {}).onExit(({ exitCode }) => {
    process.exitCode = exitCode === 7 ? 0 : 1;
  });
"
echo "the bundle starts"
EOF
