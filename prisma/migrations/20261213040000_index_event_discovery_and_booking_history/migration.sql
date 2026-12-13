BEGIN;

CREATE EXTENSION IF NOT EXISTS "pg_trgm";

CREATE INDEX "events_starts_at_id_idx" ON "events" ("starts_at", "id");
CREATE INDEX "events_search_trgm_idx"
ON "events" USING GIN ("title" gin_trgm_ops, "venue" gin_trgm_ops);

CREATE INDEX "bookings_user_created_at_id_idx"
ON "bookings" ("user_id", "created_at" DESC, "id" DESC);
DROP INDEX "bookings_user_id_idx";

COMMIT;
