# ADR 0005 — On-device text recognition for knowledge ingestion

Date: 2026-12-11 · Status: accepted · Review: at the start of M4, when the package is chosen and
measured

Context: `docs/spec/logic/L13-knowledge.md` §5.2.1. A knowledge item can opt in to reading text
in images and in PDF pages without a text layer (`read_images`). R58 forbids closing this by
leaving such files unread, so Koda needs a recognition path that works offline and costs nothing,
plus one that uses a model the user already pays for.

## Decisions

1. **Tesseract compiled to WebAssembly, run in the embedder worker.** The embedder worker already
   hosts the on-device model runtime (L11 §5.9) and its download, consent and checksum handling, so
   recognition reuses that machinery and never runs on the Core thread. The ingest worker keeps
   the hostile-input work: it decodes the image or renders the PDF page (150 dpi, EXIF stripped) and
   hands only the bitmap to the embedder worker. Recognition has a 60 s per page timeout; a page
   that fails marks that document `failed` with the reason and the item continues (L13 §6).
   WebAssembly means no native build per platform and nothing in `asarUnpack`.
2. **Language data on demand.** English and Portuguese language data are not bundled. They are
   downloaded the first time the user turns on local reading and accepts the download
   (`knowledge.acceptOcrDownload`), from a pinned host at a pinned revision, and their sha256 is
   checked against the app's model manifest before use, as for the embedding model (L11 §5.9): a
   file whose hash differs is deleted and the download fails. The UI shows the download
   size read from the manifest, never a hard-coded figure.
3. **Opt-in per source.** `read_images` is `off` by default on every knowledge item; turning it on
   is a per-item choice (`knowledge.setMediaReading`). With it off, images are skipped and a single
   image upload is refused with `knowledge.needs_reading`, whose message offers turning it on.
4. **Alternative: a vision-capable model.** `read_images = 'model'` sends each page image to a
   connected model that accepts image input (`ocr_model_id`). It is billed by the provider, goes
   through L13's cost guard (estimate, confirmation above 200 pages, budget check per batch) and
   is recorded in the ledger with `purpose = 'ocr'` (L21). Turning it on is local-only (`accessFor`,
   L13 §3.2), so a paired device cannot start provider calls. Its output is untrusted text like any page.

## Not yet known (honest numbers)

- **Licence:** the package is not yet in `node_modules`, so its licence and the licence of the
  language data are to be verified at M4 from the package metadata before the dependency is added.
  If either is incompatible with Koda's MIT licence, this ADR is revisited before M4 ships.
- **Size:** download size of the engine and of each language file: to measure at M4.
- **Performance budget:** time per page on the reference 4-core laptop, peak memory of the embedder
  worker while recognising, and the effect on embedding throughput when both run: to measure at M4.
  L13 §8 gets the measured budget in the same change.

## Consequences

- The coordinator adds the dependency at M4 (`package.json`, lockfile) and the language data
  entries to the model manifest (L13 §11, Contracts).
- The embedder worker now serves two kinds of work; whether a long recognition job delays query
  embeddings for recall is part of the M4 measurement above.
- Tests use a fake recognition engine in the worker (L13 §10 criterion 2); the real engine is
  exercised by a manual check on each platform at M4.
