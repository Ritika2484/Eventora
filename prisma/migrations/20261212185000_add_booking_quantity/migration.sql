ALTER TABLE "bookings"
ADD COLUMN "quantity" INTEGER,
ADD CONSTRAINT "bookings_quantity_positive" CHECK ("quantity" > 0);
