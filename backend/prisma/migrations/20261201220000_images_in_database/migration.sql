-- Store photos in the database instead of on disk (works on Vercel and other hosts without a lasting disk).
-- Existing posts keep their row but lose their old image file reference; reset the lab data after upgrading.
ALTER TABLE "Post" ADD COLUMN "imageData" BYTEA NOT NULL DEFAULT '\x'::bytea,
                   ADD COLUMN "imageMime" TEXT NOT NULL DEFAULT 'image/svg+xml';
ALTER TABLE "Post" ALTER COLUMN "imageData" DROP DEFAULT,
                   ALTER COLUMN "imageMime" DROP DEFAULT;
ALTER TABLE "Post" DROP COLUMN "imagePath";
