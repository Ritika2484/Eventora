BEGIN;

CREATE TYPE "user_role" AS ENUM ('USER', 'ADMIN');

ALTER TABLE "users"
    ADD COLUMN "password_hash" TEXT,
    ADD COLUMN "role" "user_role" NOT NULL DEFAULT 'USER';

ALTER TABLE "events"
    ADD COLUMN "title" TEXT,
    ADD COLUMN "starts_at" TIMESTAMPTZ(3);

COMMIT;
