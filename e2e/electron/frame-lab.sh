#!/usr/bin/env bash
# Run from a disposable checkout with offline dependencies. All mounts are namespace-local.
set -euo pipefail
lab=$(mktemp -d)
trap 'rm -f "$lab/resolv.conf" "$lab/nsswitch.conf" "$lab/hosts"; rmdir "$lab"' EXIT
printf 'nameserver 127.0.0.1\noptions attempts:1 timeout:1\n' > "$lab/resolv.conf"
printf 'hosts: files dns\n' > "$lab/nsswitch.conf"
printf '127.0.0.1 localhost\n' > "$lab/hosts"

bwrap --unshare-user --unshare-net --unshare-ipc --unshare-pid --die-with-parent \
  --uid 0 --gid 0 --cap-add CAP_NET_BIND_SERVICE --ro-bind / / --proc /proc --dev /dev \
  --tmpfs /run --tmpfs /tmp --tmpfs /etc --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/alternatives /etc/alternatives \
  --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind /etc/passwd /etc/passwd \
  --ro-bind /etc/group /etc/group --ro-bind "$lab/hosts" /etc/hosts \
  --ro-bind "$lab/nsswitch.conf" /etc/nsswitch.conf --ro-bind "$lab/resolv.conf" /etc/resolv.conf \
  --ro-bind "$lab/resolv.conf" /run/koda-frame-loopback --bind "$PWD" /tmp/lab --chdir /tmp/lab \
  --clearenv --setenv PATH "$PATH" --setenv HOME /tmp/home --setenv CI 1 --setenv KODA_REQUIRE_SANDBOX 1 \
  bash -ec '
    mkdir -p "$HOME"
    test "$(ip -o link show | cut -d: -f2)" = " lo"
    test -z "$(ip route)"
    node -e "const s=require(\"node:dgram\").createSocket(\"udp4\");s.bind(53,\"127.0.0.1\",()=>s.close())"
    pnpm exec electron-vite build --mode test
    for unit in main preload renderer; do test -f "out/$unit/koda-test-build.txt"; done
    if node --experimental-strip-types scripts/release-bundle.ts >/tmp/frame-release-check 2>&1; then
      echo "Test build unexpectedly accepted by release check" >&2
      exit 1
    fi
    grep -q "Not a release build" /tmp/frame-release-check
    echo "Frame lab found all three markers and rejected the test build for release"
    KODA_FRAME_PACKET_WITNESS=1 xvfb-run -a pnpm exec playwright test -c playwright.electron.config.ts --retries=0 e2e/electron/frames.electron.ts
  '
