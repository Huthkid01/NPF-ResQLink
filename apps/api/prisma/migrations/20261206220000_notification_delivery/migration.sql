ALTER TYPE "notification_channel" ADD VALUE IF NOT EXISTS 'sms';
ALTER TYPE "notification_channel" ADD VALUE IF NOT EXISTS 'web_push';

CREATE TYPE "notification_delivery_status" AS ENUM ('queued', 'published', 'failed');

ALTER TABLE "notifications"
  ADD COLUMN "delivery_status" "notification_delivery_status" NOT NULL DEFAULT 'published',
  ADD COLUMN "failure_reason" TEXT;

ALTER TABLE "notifications" ALTER COLUMN "delivery_status" SET DEFAULT 'queued';

CREATE INDEX "notifications_tenant_id_delivery_status_idx" ON "notifications"("tenant_id", "delivery_status");

CREATE TABLE "push_subscriptions" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
CREATE INDEX "push_subscriptions_user_id_idx" ON "push_subscriptions"("user_id");

ALTER TABLE "push_subscriptions"
  ADD CONSTRAINT "push_subscriptions_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
