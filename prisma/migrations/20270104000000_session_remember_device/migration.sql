-- "Remember this device" and a hard limit on how long a session can be renewed.
-- Existing sessions were all long-lived, so they stay remembered; their hard limit is
-- 90 days from sign-in (the same as a new remembered session).
ALTER TABLE "sessions" ADD COLUMN "absolute_expires_at" TIMESTAMPTZ(3);
ALTER TABLE "sessions" ADD COLUMN "remember" BOOLEAN NOT NULL DEFAULT true;

UPDATE "sessions" SET "absolute_expires_at" = "created_at" + INTERVAL '90 days';

ALTER TABLE "sessions" ALTER COLUMN "absolute_expires_at" SET NOT NULL;
