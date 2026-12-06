-- Role assignments, password reset, soft delete, and last-known incident location.

ALTER TABLE "tenants" ADD COLUMN "deleted_at" TIMESTAMPTZ(3);

ALTER TABLE "users" ADD COLUMN "command_id" UUID;
ALTER TABLE "users" ADD COLUMN "deleted_at" TIMESTAMPTZ(3);

ALTER TABLE "police_stations" ADD COLUMN "deleted_at" TIMESTAMPTZ(3);
ALTER TABLE "response_units" ADD COLUMN "deleted_at" TIMESTAMPTZ(3);
ALTER TABLE "emergency_contacts" ADD COLUMN "deleted_at" TIMESTAMPTZ(3);

ALTER TABLE "incidents" ADD COLUMN "command_id" UUID;
ALTER TABLE "incidents" ADD COLUMN "current_unit_id" UUID;
ALTER TABLE "incidents" ADD COLUMN "anonymous" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "incidents" ADD COLUMN "location_recorded_at" TIMESTAMPTZ(3);
ALTER TABLE "incidents" ADD COLUMN "last_latitude" DOUBLE PRECISION;
ALTER TABLE "incidents" ADD COLUMN "last_longitude" DOUBLE PRECISION;
ALTER TABLE "incidents" ADD COLUMN "last_accuracy_meters" DOUBLE PRECISION;
ALTER TABLE "incidents" ADD COLUMN "last_location_at" TIMESTAMPTZ(3);

UPDATE "incidents"
SET
  "last_latitude" = "latitude",
  "last_longitude" = "longitude",
  "last_accuracy_meters" = "accuracy_meters",
  "last_location_at" = "created_at",
  "location_recorded_at" = "created_at"
WHERE "last_latitude" IS NULL;

CREATE TABLE "user_roles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_key" TEXT NOT NULL,
    "tenant_id" UUID,
    "command_id" UUID,
    "station_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),
    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "password_resets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "password_resets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "user_roles_user_id_role_key_key" ON "user_roles"("user_id", "role_key");
CREATE INDEX "user_roles_tenant_id_role_key_idx" ON "user_roles"("tenant_id", "role_key");
CREATE UNIQUE INDEX "password_resets_token_hash_key" ON "password_resets"("token_hash");
CREATE INDEX "password_resets_user_id_idx" ON "password_resets"("user_id");
CREATE INDEX "users_command_id_idx" ON "users"("command_id");
CREATE INDEX "users_deleted_at_idx" ON "users"("deleted_at");
CREATE INDEX "incidents_command_id_idx" ON "incidents"("command_id");
CREATE INDEX "incidents_current_unit_id_idx" ON "incidents"("current_unit_id");

ALTER TABLE "users" ADD CONSTRAINT "users_command_id_fkey" FOREIGN KEY ("command_id") REFERENCES "police_commands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_key_fkey" FOREIGN KEY ("role_key") REFERENCES "roles"("key") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_command_id_fkey" FOREIGN KEY ("command_id") REFERENCES "police_commands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "password_resets" ADD CONSTRAINT "password_resets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "incidents" ADD CONSTRAINT "incidents_command_id_fkey" FOREIGN KEY ("command_id") REFERENCES "police_commands"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_current_unit_id_fkey" FOREIGN KEY ("current_unit_id") REFERENCES "response_units"("id") ON DELETE SET NULL ON UPDATE CASCADE;
