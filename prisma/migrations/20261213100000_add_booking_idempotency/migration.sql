BEGIN;

CREATE TABLE "booking_idempotency" (
    "user_id" UUID NOT NULL,
    "key" VARCHAR(255) NOT NULL,
    "booking_id" UUID NOT NULL,
    "available_seats" INTEGER NOT NULL,

    CONSTRAINT "booking_idempotency_pkey" PRIMARY KEY ("user_id", "key"),
    CONSTRAINT "booking_idempotency_booking_id_key" UNIQUE ("booking_id"),
    CONSTRAINT "booking_idempotency_available_seats_check" CHECK ("available_seats" >= 0),
    CONSTRAINT "booking_idempotency_booking_id_fkey" FOREIGN KEY ("booking_id")
        REFERENCES "bookings" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

COMMIT;
