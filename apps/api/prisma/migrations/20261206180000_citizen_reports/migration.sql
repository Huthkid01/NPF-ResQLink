-- Citizen report categories, idempotent submissions, and silent-SOS flag.
-- New enum values are not used in this migration.

ALTER TYPE "incident_category" ADD VALUE IF NOT EXISTS 'kidnapping';
ALTER TYPE "incident_category" ADD VALUE IF NOT EXISTS 'armed_robbery';
ALTER TYPE "incident_category" ADD VALUE IF NOT EXISTS 'assault';
ALTER TYPE "incident_category" ADD VALUE IF NOT EXISTS 'domestic_violence';
ALTER TYPE "incident_category" ADD VALUE IF NOT EXISTS 'suspicious_activity';
ALTER TYPE "incident_category" ADD VALUE IF NOT EXISTS 'terrorist_threat';
ALTER TYPE "incident_category" ADD VALUE IF NOT EXISTS 'road_emergency';
ALTER TYPE "incident_category" ADD VALUE IF NOT EXISTS 'missing_person';
ALTER TYPE "incident_category" ADD VALUE IF NOT EXISTS 'medical_emergency';
ALTER TYPE "incident_category" ADD VALUE IF NOT EXISTS 'other_security_threat';

ALTER TABLE "incidents" ADD COLUMN "client_request_id" TEXT;
ALTER TABLE "incidents" ADD COLUMN "discreet" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "incidents_client_request_id_key" ON "incidents"("client_request_id");
