import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppError } from "../../lib/errors.js";
import { parseInput } from "../../lib/validate.js";
import { prisma } from "../../plugins/prisma.js";
import { actor, authenticate, requirePermission } from "../auth/guard.js";
import { savePushSubscription } from "./service.js";

export async function registerNotificationRoutes(app: FastifyInstance) {
  app.post("/api/v1/notifications/read-all", { preHandler: [authenticate, requirePermission("notifications:read")] }, async (request) => {
    const auth = actor(request);
    await prisma.notification.updateMany({
      where: { userId: auth.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { data: { read: true } };
  });

  app.get("/api/v1/notifications", { preHandler: [authenticate, requirePermission("notifications:read")] }, async (request) => {
    const auth = actor(request);
    const rows = await prisma.notification.findMany({
      where: { userId: auth.userId },
      orderBy: { createdAt: "desc" },
      take: 40,
    });
    return {
      data: rows.map((row) => ({
        id: row.id,
        type: row.type,
        title: row.title,
        body: row.body,
        channel: row.channel,
        incidentId: row.incidentId,
        deliveryStatus: row.deliveryStatus,
        failureReason: row.failureReason,
        deliveredAt: row.deliveredAt?.toISOString() ?? null,
        readAt: row.readAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        metadata: row.metadata,
      })),
    };
  });

  app.post("/api/v1/notifications/:id/read", { preHandler: [authenticate, requirePermission("notifications:read")] }, async (request) => {
    const auth = actor(request);
    const params = parseInput(z.object({ id: z.string().uuid() }), request.params);
    const result = await prisma.notification.updateMany({
      where: { id: params.id, userId: auth.userId, readAt: null },
      data: { readAt: new Date() },
    });
    if (result.count === 0) {
      const exists = await prisma.notification.findFirst({ where: { id: params.id, userId: auth.userId }, select: { id: true } });
      if (!exists) throw new AppError("NOT_FOUND", "Notification not found.", 404);
    }
    return { data: { read: true } };
  });

  app.post("/api/v1/notifications/push-subscriptions", { preHandler: [authenticate] }, async (request) => {
    const auth = actor(request);
    const body = parseInput(
      z.object({
        endpoint: z.string().url(),
        keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
      }),
      request.body,
    );
    await savePushSubscription(auth.userId, { endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth });
    return { data: { stored: true, sent: false } };
  });
  }
