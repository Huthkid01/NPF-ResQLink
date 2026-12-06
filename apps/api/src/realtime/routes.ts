import type { FastifyInstance } from "fastify";
import { coordinateSchema, isRoleKey } from "@resqlink/shared";
import { getConfig } from "../config.js";
import { logger } from "../lib/logger.js";
import { hashToken, verifyAccessToken } from "../lib/tokens.js";
import { principalFromUserId } from "../modules/auth/service.js";
import { prisma } from "../plugins/prisma.js";
import { addTrackedLocation } from "../modules/incidents/service.js";
import { realtime } from "./hub.js";
import { staffRealtimeRooms } from "./rooms.js";

type ClientMessage =
  | { type: "auth"; token?: string }
  | { type: "track"; token?: string }
  | { type: "location"; token?: string; latitude?: number; longitude?: number; accuracyMeters?: number; recordedAt?: string };

export async function registerRealtimeRoutes(app: FastifyInstance) {
  app.get("/ws", { websocket: true }, (socket) => {
    const leave: Array<() => void> = [];
    let authorized = false;
    const timer = setTimeout(() => {
      if (!authorized) socket.close(4001, "auth timeout");
    }, 8000);

    socket.on("message", (raw) => {
      const text = raw.toString();
      if (text.length > 8192) {
        socket.send(JSON.stringify({ type: "error", message: "That message was too large." }));
        return;
      }
      void handleMessage(text).catch((error: unknown) => {
        logger.warn({ err: error }, "websocket message failed");
        socket.send(JSON.stringify({ type: "error", message: "The connection could not be authorized." }));
      });
    });

    socket.on("close", () => {
      clearTimeout(timer);
      for (const unsubscribe of leave) unsubscribe();
    });

    async function handleMessage(raw: string) {
      const message = JSON.parse(raw) as ClientMessage;
      if (message.type === "auth" && message.token) {
        const claims = await verifyAccessToken(message.token, getConfig().jwtAccessSecret);
        if (!isRoleKey(claims.role)) throw new Error("invalid role");
        const principal = await principalFromUserId(claims.sub);
        authorized = true;
        clearTimeout(timer);
        for (const room of staffRealtimeRooms(principal)) leave.push(realtime.join(room, socket));
        socket.send(JSON.stringify({ type: "ready" }));
        return;
      }
      if (message.type === "track" && message.token) {
        const incident = await prisma.incident.findUnique({
          where: { trackingTokenHash: hashToken(message.token) },
          select: { id: true },
        });
        if (!incident) {
          socket.send(JSON.stringify({ type: "error", message: "Tracking code was not found." }));
          return;
        }
        authorized = true;
        clearTimeout(timer);
        leave.push(realtime.join(`incident:${incident.id}`, socket));
        socket.send(JSON.stringify({ type: "ready" }));
        return;
      }
      if (message.type === "location" && message.token) {
        try {
          const parsed = coordinateSchema.safeParse({
            latitude: message.latitude,
            longitude: message.longitude,
            accuracyMeters: message.accuracyMeters,
            recordedAt: message.recordedAt,
          });
          if (!parsed.success) {
            socket.send(JSON.stringify({ type: "location.error", message: "That location was not saved." }));
            return;
          }
          const saved = await addTrackedLocation(message.token, parsed.data);
          socket.send(JSON.stringify({ type: "location.saved", recordedAt: saved.data.recordedAt }));
        } catch (error) {
          logger.warn({ err: error }, "citizen location was not saved");
          socket.send(JSON.stringify({ type: "location.error", message: "That location was not saved." }));
        }
      }
    }
  });
}
