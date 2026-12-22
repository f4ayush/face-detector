-- CreateEnum
CREATE TYPE "ImageStatus" AS ENUM ('UPLOADED', 'PROCESSING', 'ACCEPTED', 'REJECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "RejectionReason" AS ENUM ('INVALID_FORMAT', 'TOO_SMALL', 'LOW_RESOLUTION', 'BLURRY', 'NO_FACE', 'FACE_TOO_SMALL', 'MULTIPLE_FACES', 'TOO_SIMILAR');

-- CreateTable
CREATE TABLE "batches" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "images" (
    "id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "status" "ImageStatus" NOT NULL DEFAULT 'UPLOADED',
    "original_filename" VARCHAR(255) NOT NULL,
    "original_mime" VARCHAR(100) NOT NULL,
    "original_size_bytes" INTEGER NOT NULL,
    "original_key" VARCHAR(255),
    "processed_key" VARCHAR(255),
    "thumbnail_key" VARCHAR(255),
    "format" VARCHAR(10),
    "width" INTEGER,
    "height" INTEGER,
    "phash" BIGINT,
    "blur_score" DOUBLE PRECISION,
    "face_count" INTEGER,
    "face_box" JSONB,
    "rejection_reason" "RejectionReason",
    "rejection_detail" VARCHAR(500),
    "checks" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error_message" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "processed_at" TIMESTAMPTZ(3),

    CONSTRAINT "images_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "images_original_key_key" ON "images"("original_key");

-- CreateIndex
CREATE UNIQUE INDEX "images_processed_key_key" ON "images"("processed_key");

-- CreateIndex
CREATE UNIQUE INDEX "images_thumbnail_key_key" ON "images"("thumbnail_key");

-- CreateIndex
CREATE INDEX "images_batch_id_status_idx" ON "images"("batch_id", "status");

-- CreateIndex
CREATE INDEX "images_batch_id_phash_idx" ON "images"("batch_id", "phash");

-- CreateIndex
CREATE INDEX "images_status_created_at_idx" ON "images"("status", "created_at");

-- CreateIndex
CREATE INDEX "images_batch_id_created_at_id_idx" ON "images"("batch_id", "created_at", "id");

-- AddForeignKey
ALTER TABLE "images" ADD CONSTRAINT "images_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
