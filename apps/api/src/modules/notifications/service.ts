import type { Notification, NotificationChannel, Prisma } from "@prisma/client";
import { getConfig } from "../../config.js";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../plugins/prisma.js";
import { getBullConnection } from "../../plugins/redis.js";
import { realtime } from "../../realtime/hub.js";
import { dashboardAttempt, smsAttempt, webPushAttempt, type DeliveryAttempt } from "./adapters.js";
import { enqueueNotificationDelivery } from "./queue.js";

export async function notifyUsers(input: {
  tenantId: string;
  userIds: string[];
  incidentId?: string | null;
  type: string;
  title: string;
  body: string;
}): Promise<void> {
  const uniqueIds = [...new Set(input.userIds)];
  if (uniqueIds.length === 0) return;
  const config = getConfig();
  const channels: NotificationChannel[] = ["in_app"];
  if (config.smsProvider === "http" && config.smsHttpUrl) channels.push("sms");
  if (config.webPushPublicKey && config.webPushPrivateKey && config.webPushSubject) channels.push("web_push");

  let rows: Array<{ id: string }> = [];
  try {
    rows = await prisma.notification.createManyAndReturn({
      data: uniqueIds.flatMap((userId) =>
        channels.map((channel) => ({
          tenantId: input.tenantId,
          userId,
          incidentId: input.incidentId ?? null,
          channel,
          type: input.type,
          title: input.title,
          body: input.body,
          deliveryStatus: "queued" as const,
          metadata: { humanAcknowledged: false } as Prisma.InputJsonValue,
        })),
      ),
      select: { id: true },
    });
  } catch (error) {
    logger.error({ err: error, incidentId: input.incidentId }, "notification rows were not stored");
    return;
  }

  try {
    await enqueueNotificationDelivery(getBullConnection(), rows.map((row) => row.id));
  } catch (error) {
    logger.error({ err: error, incidentId: input.incidentId }, "notification queue rejected the jobs");
    await prisma.notification.updateMany({
      where: { id: { in: rows.map((row) => row.id) }, deliveryStatus: "queued" },
      data: { deliveryStatus: "failed", failureReason: "The delivery queue was unavailable. The alert was not sent." },
    });
  }
}

export async function deliverNotification(notificationId: string): Promise<void> {
  const row = await prisma.notification.findUnique({ where: { id: notificationId } });
  if (!row || row.deliveryStatus === "published") return;
  const attempt = await attemptDelivery(row);
  await prisma.notification.update({
    where: { id: row.id },
    data: {
      deliveryStatus: attempt.status,
      deliveredAt: attempt.ok && row.channel !== "in_app" ? new Date() : null,
      failureReason: attempt.ok ? null : attempt.detail,
      metadata: { humanAcknowledged: false, provider: attempt.provider, detail: attempt.detail } as Prisma.InputJsonValue,
    },
  });
}

async function attemptDelivery(row: Notification): Promise<DeliveryAttempt> {
  if (row.channel === "in_app") {
    await realtime.publish(`user:${row.userId}`, {
      type: "notification.created",
      data: { userId: row.userId, incidentId: row.incidentId, notificationType: row.type },
    });
    return dashboardAttempt();
  }
  if (row.channel === "sms") {
    const user = await prisma.user.findUnique({ where: { id: row.userId }, select: { phone: true } });
    return sendSms(user?.phone ?? null, row.body);
  }
  if (row.channel === "web_push") return sendWebPush(row.userId, row.body);
  return { ok: false, status: "failed", provider: row.channel, detail: "This notification channel is not sent. No message was sent." };
}

async function sendWebPush(userId: string, body: string): Promise<DeliveryAttempt> {
  const config = getConfig();
  const configured = Boolean(config.webPushPublicKey && config.webPushPrivateKey && config.webPushSubject);
  const subscriptions = await prisma.pushSubscription.findMany({ where: { userId } });
  if (!configured || subscriptions.length === 0) return webPushAttempt(configured, subscriptions.length, null);
  try {
    const webpush = await import("web-push");
    webpush.setVapidDetails(config.webPushSubject!, config.webPushPublicKey!, config.webPushPrivateKey!);
    const results = await Promise.all(
      subscriptions.map(async (subscription) => {
        try {
          await webpush.sendNotification(
            { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
            body,
          );
          return true;
        } catch (error) {
          logger.warn({ err: error, userId }, "web push endpoint rejected the notification");
          return false;
        }
      }),
    );
    return webPushAttempt(true, subscriptions.length, results.some(Boolean));
  } catch (error) {
    logger.warn({ err: error }, "web push sender is not available");
    return { ok: false, status: "failed", provider: "web_push", detail: "Web Push sending is not available on this server. No push was sent." };
  }
}

async function sendSms(phone: string | null, body: string): Promise<DeliveryAttempt> {
  const config = getConfig();
  if (config.smsProvider !== "http" || !config.smsHttpUrl) return smsAttempt("none", null);
  if (!phone) return { ok: false, status: "failed", provider: "http", detail: "The account has no phone number. No SMS was sent." };
  try {
    const response = await fetch(config.smsHttpUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(config.smsHttpToken ? { authorization: `Bearer ${config.smsHttpToken}` } : {}),
      },
      body: JSON.stringify({ to: phone, body }),
    });
    return smsAttempt("http", response.status);
  } catch (error) {
    logger.warn({ err: error }, "sms provider request failed");
    return smsAttempt("http", null);
  }
}

export async function savePushSubscription(
  userId: string,
  input: { endpoint: string; p256dh: string; auth: string },
): Promise<void> {
  await prisma.pushSubscription.upsert({
    where: { endpoint: input.endpoint },
    update: { userId, p256dh: input.p256dh, auth: input.auth },
    create: { userId, endpoint: input.endpoint, p256dh: input.p256dh, auth: input.auth },
  });
}

export async function staffRecipientIds(tenantId: string, stationId: string | null): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: {
      tenantId,
      status: "active",
      OR: [
        { roleKey: "tenant_admin" },
        {
          roleKey: { in: ["dispatcher", "station_admin"] },
          OR: [{ stationId: null }, ...(stationId ? [{ stationId }] : [])],
        },
      ],
    },
    select: { id: true },
  });
  return users.map((user) => user.id);
}
