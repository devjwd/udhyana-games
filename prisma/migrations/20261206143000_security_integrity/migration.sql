CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Booking"
ADD CONSTRAINT "Booking_no_overlap"
EXCLUDE USING gist (
  "consoleId" WITH =,
  tstzrange("startTime", "endTime", '[)') WITH &&
)
WHERE (status IN ('PENDING', 'CONFIRMED'));
