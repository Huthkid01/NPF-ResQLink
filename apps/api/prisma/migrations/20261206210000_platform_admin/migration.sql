ALTER TABLE "tenant_settings" ADD COLUMN "contract_status" TEXT NOT NULL DEFAULT 'trial';
ALTER TABLE "tenant_settings" ADD COLUMN "contract_reference" TEXT;
ALTER TABLE "tenant_settings" ADD COLUMN "contract_starts_on" TIMESTAMPTZ(3);
ALTER TABLE "tenant_settings" ADD COLUMN "contract_ends_on" TIMESTAMPTZ(3);
ALTER TABLE "tenant_settings" ADD COLUMN "contract_notes" TEXT;

CREATE TABLE "platform_config" (
  "id" TEXT NOT NULL DEFAULT 'platform',
  "maintenance_message" TEXT NOT NULL DEFAULT '',
  "support_contact" TEXT NOT NULL DEFAULT '',
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_config_pkey" PRIMARY KEY ("id")
);
