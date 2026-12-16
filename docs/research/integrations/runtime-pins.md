# Managed runtime metadata for M5

Checked 2026-12-16 UTC. The [build manifest input](../../../resources/managed-runtimes.json) contains 16 primary and two compatibility records
covering both architectures on the four L29 §5.6 targets. Versions omit the leading
`v`. In `os`, `linux` means glibc and `linux-musl` means musl. Detect the target libc
explicitly, including on a remote host. Select by the target, never the controller.

## Release evidence

- [Node release schedule](https://github.com/nodejs/Release/blob/main/schedule.json),
  [release status](https://nodejs.org/en/about/previous-releases),
  [official index](https://nodejs.org/dist/index.json) and
  [release announcement](https://nodejs.org/en/blog/release/v26.15.0) agree on the
  active LTS line, Lithium. The schedule gives 2026-10-28 for LTS and 2027-10-20 for
  maintenance. The first LTS in the release index was 26.15.0, dated 2026-12-07,
  with npm 11.21.3. This pin is for managed MCP Node. L29 §5.6 separately describes
  the Node 24 host Core runtime.
- Six standard Node archive digests came from the exact filename rows in
  [SHASUMS256.txt](https://nodejs.org/dist/v26.15.0/SHASUMS256.txt). Sizes are the
  HTTP HEAD Content-Length on each JSON URL. The human-readable directory rounds them.
- Both musl archives follow L29 §5.10's [unofficial builds](https://github.com/nodejs/unofficial-builds)
  rule. Matched [checksums](https://unofficial-builds.nodejs.org/download/release/v26.15.0/SHASUMS256.txt)
  and checked HEAD against exact bytes in the [directory](https://unofficial-builds.nodejs.org/download/release/v26.15.0/).
  These artifacts lack the official signature assurance. The official release also lists
  an [x64 musl archive](https://nodejs.org/dist/v26.15.0/node-v26.15.0-linux-x64-musl.tar.gz)
  at 62,603,218 bytes, SHA-256 `1185c0f0c81e4ae00f307b783b22d64b15e9f6b048666e35f4d7c199808ef820`.
  It differs from the unofficial archive. Consider switching x64 after a documented
  decision and compatibility check. Never substitute one URL under the other's digest.
  The official index had no matching arm64 musl archive.
- [Astral release 0.13.16](https://github.com/astral-sh/uv/releases/tag/0.13.16) was
  the [latest stable release](https://api.github.com/repos/astral-sh/uv/releases/latest)
  observed, published 2026-12-16 03:51:36 UTC. Read each architecture's URL, byte
  count and digest from the [tagged GitHub release API](https://api.github.com/repos/astral-sh/uv/releases/tags/0.13.16).
  Fetched the eight corresponding public text files (append `.sha256` to each uv archive
  URL in the JSON). Each listed the same filename and digest as the archive's API record.
  The checksum sidecar's own API digest hashes the text file.

## Compatibility and verification still required

[Node 26.15.0 platform requirements](https://github.com/nodejs/node/blob/v26.15.0/BUILDING.md#platform-list)
set macOS 13.5 on both architectures. [Node 24.24.0](https://github.com/nodejs/node/blob/v24.24.0/BUILDING.md#platform-list)
has the same minimum. L29's macOS 13+ includes 13.0–13.4, so use
[Node 22.24.0](https://github.com/nodejs/node/blob/v22.24.0/BUILDING.md#platform-list)
with npm 10.9.9 on that subset. Selected the latest supported 22.x from the distribution
index, checked both archive digests against
[SHASUMS256.txt](https://nodejs.org/dist/v22.24.0/SHASUMS256.txt) and read exact byte
counts with HEAD. Run installation on those systems before claiming coverage. Check glibc 2.28 and kernel 4.18 requirements on standard Linux,
the official x64 musl requirements (kernel 6.12 and musl 1.2.5) if adopting it and each
unofficial build independently. Check [uv platform support](https://docs.astral.sh/uv/reference/policies/platforms/)
against the actual host fleet. Archive availability alone proves no runtime compatibility.

No archive body was downloaded, unpacked, executed or independently hashed. The release
gate must verify the actual bytes, Node OpenPGP signature against reviewed release keys,
uv GitHub artifact attestations, licences, archive layout, supported platforms and smoke
tests. No mirror was provisioned or checked. Add a release mirror only after publishing
the identical verified bytes. The managed Python minor and uv's Python distribution
checks are separate release inputs. No Python download was attempted.

## Installation and launch recommendations

1. Prefer a qualifying system runtime per L15, unless the local preference requests managed.
   Confirm source, size, location and major changes before download. Use a private temporary
   sibling on the same filesystem. Restrict HTTPS and redirect destinations to reviewed
   release hosts. Send no credentials. Stream with an exact byte cap and verify SHA-256
   before extraction. On mismatch clean up and stop without retrying that pin.
2. Unpack ZIP on Windows or tar.gz elsewhere through a bounded reader. Reject absolute or
   escaping paths, special devices, path collisions and escaping links. Resolve safe
   internal links without allowing later writes through a link. Keep the bundled npm
   directory and licences. Check the actual root layout on release fixtures.
3. Check pinned versions with direct executable calls in an allow-listed environment.
   Resolve npm through the bundled npm-cli.js under the verified Node tree. Never invoke
   shell shims or Electron as Node. Verify executables stay inside staging, then rename
   atomically. Limit PATH changes to MCP children. Give uv private Python and cache roots
   as L15 §5.17 specifies. Hold earlier versions until the last active child exits.
