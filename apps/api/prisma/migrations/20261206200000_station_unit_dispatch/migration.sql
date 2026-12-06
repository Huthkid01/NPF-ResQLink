ALTER TYPE "unit_status" ADD VALUE IF NOT EXISTS 'busy';
ALTER TYPE "unit_status" ADD VALUE IF NOT EXISTS 'unavailable';

ALTER TABLE "police_stations" ADD COLUMN "jurisdiction_radius_meters" INTEGER NOT NULL DEFAULT 5000;
ALTER TABLE "police_stations" ADD COLUMN "routing_strategy" TEXT NOT NULL DEFAULT 'gps_availability';

ALTER TABLE "response_units" ADD COLUMN "shift_label" TEXT;
