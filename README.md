# Photo Validator

Upload photos, have them validated asynchronously, and see them sorted into **Accepted** and
**Rejected** with a clear reason for every rejection. Modelled on the "Upload photos" step of
AI-headshot products: the user needs a handful of good, distinct, in-focus portraits of one
person.

- **Frontend:** React 19 + TypeScript + Vite + Tailwind. Client-side magic-byte validation,
  instant previews (HEIC decoded in the browser), upload progress, live status via Server-Sent
  Events with a polling fallback.
- **API:** Node 22, Express 5, Prisma 6, PostgreSQL 16, S3-compatible object storage.
- **Worker:** separate process, pg-boss queue (Postgres-backed), sharp + heic-convert for
  decoding, TensorFlow.js + face-api for face detection, DCT perceptual hashing for
  near-duplicate detection.

---

## Quick start

Prerequisites: Node ≥ 20.11, Docker Desktop.

```bash
cp .env.example .env          # every value has a working local default
docker compose up -d          # Postgres 16 + RustFS (S3-compatible) on 5433 / 9000
npm install                   # installs all workspaces, generates the Prisma client
npm run db:migrate            # applies migrations to the local database
npm run dev                   # API :4000, worker, web :5173 (concurrently)
```

Open <http://localhost:5173>. The S3 web console is at <http://localhost:9001>
(`rustfsadmin` / `rustfsadmin`).

> MinIO's public Docker images were withdrawn in 2025, so the compose file uses
> [RustFS](https://github.com/rustfs/rustfs), an Apache-2.0 S3-compatible server with the
> same ports. The API talks plain S3 through the AWS SDK v3; point `S3_ENDPOINT` /
> credentials at AWS S3, Cloudflare R2 or any other S3 API and nothing else changes. The API
> creates the bucket on startup if it does not exist.

### Everyday commands

| Command                              | What it does                                                   |
| ------------------------------------ | -------------------------------------------------------------- |
| `npm run dev`                        | API + worker + web with hot reload                             |
| `npm test`                           | Unit + integration tests (integration needs the containers up) |
| `npm run lint` / `npm run typecheck` | ESLint (flat config) / `tsc --noEmit` for every workspace      |
| `npm run build`                      | `tsup` bundle for the API, `vite build` for the web app        |
| `npm run db:studio`                  | Prisma Studio                                                  |
| `npm run inspect -w apps/api -- a.jpg b.heic` | Print faces / blur / hash metrics for your own photos |
| `npm run infra:reset`                | Stop containers and wipe their volumes                         |

---

## Architecture

```
 browser (React)                 API (Express)                 worker (pg-boss)
 ───────────────                 ─────────────                 ────────────────
 pick files ──► sniff bytes,     POST /batches/:id/images      image.validate job
 size, ext (client)              ├─ sniff magic bytes          ├─ GET original from S3
   │ bad → Rejected tile         ├─ refuse non-image / tiny    ├─ HEIC → JPEG, EXIF rotate,
   │ good → XHR multipart ─────► ├─ PUT original → S3          │  strip metadata
                                 ├─ INSERT images row          ├─ PUT processed + thumb → S3
 EventSource ◄── SSE ─────────── ├─ pg-boss send()             ├─ dimensions → faces → blur
 (per batch)      ▲              └─ 202 {images}               │  → similarity (short-circuit)
                  │                                            ├─ UPDATE row (status, reason,
                  └── LISTEN batch_events ◄── pg_notify ◄───── │  metrics, checks[])
                                                               └─ NOTIFY image_updated
```

### Repository layout

```
apps/api/        Express API + worker (two entrypoints, one codebase)
  prisma/        schema + migrations
  src/
    config/      zod-validated env → typed config + effective validation rules
    routes/      thin: parse (zod) → service → respond
    services/    upload / image / batch use-cases
    repositories/Prisma queries only (keyset pagination, grouped counts)
    storage/     S3 client, key builder, presigned URLs, bucket bootstrap
    queue/       pg-boss instance, job contracts
    realtime/    pg NOTIFY publisher, LISTEN → SSE fan-out hub
    processing/  decode, phash, face detector, validators/, pipeline orchestrator
    middleware/  error envelope, rate limits
  test/          unit (validators, hashing, decode, model inference) + integration (supertest)
  scripts/       inspect.ts (metrics for arbitrary photos)
apps/web/        Vite React SPA (hooks-based state, no global store needed)
packages/shared/ types, DTOs, rejection copy and default thresholds shared by both apps
```

### Why these choices

- **Separate worker process.** Face detection is CPU-bound (≈0.5–1 s per image). Keeping it
  out of the API process means uploads stay fast and workers scale independently
  (`WORKER_CONCURRENCY`, or more replicas).
- **pg-boss over Redis/BullMQ.** The queue lives in the same Postgres: one fewer service for
  a reviewer to run, transactional enqueue, retries with exponential backoff, dead-lettering
  and retention out of the box. Swapping to BullMQ is a change inside `queue/` only.
- **Postgres `LISTEN/NOTIFY` for realtime.** Any API replica can serve the SSE stream for
  any batch because events fan out through the database, not process memory. The client
  falls back to polling if SSE fails.
- **Store first, validate async, record everything.** Every file the user picks gets a row,
  even ones refused synchronously (wrong format, tiny). The Rejected section therefore
  survives a refresh and the audit trail (`checks` JSON) shows exactly what was measured.
- **Shared TypeScript package.** DTOs, status enums, rejection copy and default thresholds
  live once in `packages/shared`; the API also exposes its *effective* thresholds on
  `GET /api/config` so the UI never shows numbers the server isn't enforcing.

---

## Validation rules

Checks run cheapest-first and stop at the first failure; each check that ran is stored in
`images.checks` with its measured value and threshold.

| # | Rule (assignment)                 | Implementation                                                                                                                                                    | Reason code                   |
| - | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| 2 | Only JPG / PNG / HEIC             | Magic bytes via `file-type` (client does the same in JS). MIME type and extension are never trusted. Refused before anything is stored.                           | `INVALID_FORMAT`              |
| 1 | Too small (size / resolution)     | `< MIN_FILE_BYTES` (10 KB) refused synchronously; shorter side `< MIN_IMAGE_SIDE` (512 px) after decoding + EXIF rotation.                                         | `TOO_SMALL`, `LOW_RESOLUTION` |
| 6 | Multiple faces                    | SSD-MobileNetV1 (face-api) on a ≤640 px copy, `FACE_MIN_CONFIDENCE` 0.5.                                                                                           | `MULTIPLE_FACES`, `NO_FACE`   |
| 5 | Face too small                    | Largest face's longer side must be ≥ `MIN_FACE_RATIO` (12 %) of the shorter image side **and** ≥ `MIN_FACE_PIXELS` (120 px).                                       | `FACE_TOO_SMALL`              |
| 4 | Blurry                            | Variance of the Laplacian on the **face crop** (padded 25 %, normalised to 256 px). Sharp faces ≈ 50–250, gently blurred ≈ 30, clearly blurred < 15. Threshold 35. | `BLURRY`                      |
| 3 | Too similar to an existing upload | 64-bit DCT perceptual hash; Hamming distance ≤ `PHASH_MAX_DISTANCE` (10) to any accepted image in the same batch. Computed in SQL: `bit_count((phash # $1)::bit(64))`. | `TOO_SIMILAR`                 |

Notes:

- Blur is measured on the face, not the whole frame, so a portrait with a deliberately soft
  background is judged on what matters. Skin has little texture, which is why the face-crop
  threshold is lower than the "100" often quoted for whole images; the default was
  calibrated on sharp vs. gaussian-blurred portraits (see `npm run inspect`).
- Similarity runs inside a transaction holding a per-batch advisory lock, and an image's
  hash is only recorded once it passes. Two near-duplicates processed concurrently therefore
  serialise: the second one is rejected. Deleting the original and pressing **Try again** on
  the duplicate re-queues it and it is accepted.
- All thresholds are environment variables (see `.env.example`).

---

## REST API

Base URL `http://localhost:4000`. Errors use one envelope:
`{ "error": { "code": "...", "message": "...", "details"?: ... } }`.

| Method | Path                                     | Description                                                                                                  |
| ------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| GET    | `/health`, `/ready`                      | Liveness; readiness checks Postgres and the bucket                                                           |
| GET    | `/api/config`                            | Effective validation thresholds and allowed formats                                                          |
| POST   | `/api/batches`                           | Create a photo set → `201 BatchDto`                                                                          |
| GET    | `/api/batches/:id`                       | Batch with counts by status (single `GROUP BY` query)                                                        |
| GET    | `/api/batches/:id/images`                | `?status=&limit=&cursor=` keyset-paginated images with presigned preview URLs                                |
| POST   | `/api/batches/:id/images`                | `multipart/form-data`, field `files` (≤ 10 per request, ≤ 20 MB each) → `202 { images: ImageDto[] }`         |
| GET    | `/api/batches/:id/events`                | Server-Sent Events: `image_updated`, `image_deleted`                                                         |
| GET    | `/api/images/:id`                        | One image                                                                                                    |
| POST   | `/api/images/:id/retry`                  | Re-queue a rejected/failed image → `202`                                                                     |
| DELETE | `/api/images/:id`                        | Delete row now; object deletion is a retried background job → `204`                                          |

`ImageDto` carries `status`, `rejectionReason`, `rejectionDetail`, `checks[]`, `width/height`,
`blurScore`, `faceCount`, `faceBox`, and short-lived `thumbnailUrl` / `processedUrl`.

---

## Data model

```
batches  id uuid PK · created_at
images   id uuid PK · batch_id FK (cascade) · status enum · original_filename · original_mime
         original_size_bytes · original_key? · processed_key? · thumbnail_key? · format
         width · height · phash bigint · blur_score · face_count · face_box jsonb
         rejection_reason enum? · rejection_detail · checks jsonb · attempts · error_message
         created_at · updated_at · processed_at

indexes  (batch_id, status)            list / count per section
         (batch_id, phash)             similarity candidates
         (batch_id, created_at, id)    keyset pagination
         (status, created_at)          operational sweeps (stuck PROCESSING rows)
```

pg-boss keeps its own tables in the `pgboss` schema of the same database.

---

## Security

- Format decided by magic bytes on both client and server; `.txt` renamed to `.jpg` is
  caught before it reaches storage.
- Object keys are built only from server-generated UUIDs; the original filename is stored
  for display after stripping path separators and control characters.
- Bucket is private; the UI only ever receives presigned GET URLs (15 min).
- Processed derivatives are re-encoded with metadata (EXIF/GPS) stripped.
- `sharp` runs with `limitInputPixels` (50 MP) and `failOn: 'error'` against decompression
  bombs and malformed files; multer caps file size and count; JSON body limit 64 KB.
- `helmet`, strict CORS allowlist, rate limits (general + tighter on uploads), zod on every
  param/query/body, UUID validation on ids, no `x-powered-by`.
- Logs never contain file contents; auth headers are redacted if present.

---

## Scaling notes

- **Hot path is cheap.** Upload = sniff + S3 PUT + one INSERT + one enqueue. Everything
  expensive is in the worker.
- **Workers scale horizontally.** pg-boss uses `SKIP LOCKED` fetches, so N workers never
  double-process. `singletonKey` prevents duplicate jobs per image.
- **Queries stay O(log n).** Keyset pagination instead of `OFFSET`; counts via one grouped
  query on `(batch_id, status)`; similarity is a bounded scan over one batch's hashes.
- **Realtime is stateless.** SSE fan-out via Postgres NOTIFY means any API replica can serve
  any client; clients fall back to polling.
- **Next steps at larger scale** (documented, not built): presigned direct-to-S3 uploads so
  bytes bypass the API; a CDN in front of derivatives; move pg-boss to Redis/BullMQ if the
  queue outgrows Postgres; store face descriptors to detect "same photo, different crop".

---

## Testing

```bash
npm test                       # everything
npm test -w apps/api           # unit + integration (containers must be running)
npm test -w apps/web           # file validation + reducer
```

Test fixtures are generated on the fly from the MIT-licensed sample photos bundled with
`@vladmandic/face-api` (crops, blurs, re-encodes, synthetic PNGs), so no binaries are
committed. The integration suite drives the real API with supertest and runs an in-process
worker against the compose Postgres/S3, covering every rejection reason, pagination, SSE,
the batch limit, delete, and retry.

**Not covered by automated tests:** a real `.heic` file (none can be generated locally).
The HEIC path (`heic-convert` → sharp) is exercised manually; drop a photo from an iPhone
onto the UI to try it. Face/blur thresholds were tuned on a small set of photos; use
`npm run inspect -w apps/api -- <your photos>` to see the measured values before adjusting
`.env`.

---

## Configuration

See [`.env.example`](.env.example). Highlights:

| Variable                                  | Default | Meaning                                              |
| ----------------------------------------- | ------- | ---------------------------------------------------- |
| `MAX_UPLOAD_BYTES`                        | 20 MB   | Per-file cap (multer + client pre-check)             |
| `MAX_IMAGES_PER_BATCH`                    | 10      | Slots per photo set                                  |
| `MIN_FILE_BYTES` / `MIN_IMAGE_SIDE`       | 10 KB / 512 px | Size rules                                    |
| `BLUR_THRESHOLD`                          | 35      | Face-crop Laplacian variance                         |
| `MIN_FACE_RATIO` / `MIN_FACE_PIXELS`      | 0.12 / 120 | Face size rules                                   |
| `PHASH_MAX_DISTANCE`                      | 10      | Hamming distance for "too similar"                   |
| `WORKER_CONCURRENCY` / `JOB_RETRY_LIMIT`  | 2 / 3   | Worker parallelism and retries                       |
| `FACE_MODEL`                              | `ssd_mobilenetv1` | or `tiny_face_detector` for speed          |
