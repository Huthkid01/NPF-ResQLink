import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import { logger } from "../lib/logger.js";

export type RealtimeEvent = {
  type:
    | "incident.created"
    | "incident.updated"
    | "unit.location"
    | "unit.updated"
    | "notification.created";
  data: Record<string, unknown>;
};

type RoomSocket = {
  send: (data: string) => void;
};

const CHANNEL = "resqlink:realtime";

export class RealtimeHub {
  private readonly rooms = new Map<string, Set<RoomSocket>>();
  private readonly instanceId = randomUUID();
  private publisher: Redis | null = null;

  join(room: string, socket: RoomSocket): () => void {
    let members = this.rooms.get(room);
    if (!members) {
      members = new Set();
      this.rooms.set(room, members);
    }
    members.add(socket);
    return () => {
      members?.delete(socket);
      if (members && members.size === 0) this.rooms.delete(room);
    };
  }

  private dispatch(room: string, payload: string) {
    const members = this.rooms.get(room);
    if (!members) return;
    for (const socket of members) {
      try {
        socket.send(payload);
      } catch (error) {
        logger.warn({ err: error, room }, "realtime socket send failed");
      }
    }
  }

  async publish(room: string, event: RealtimeEvent): Promise<void> {
    const payload = JSON.stringify(event);
    this.dispatch(room, payload);
    if (!this.publisher) return;
    try {
      await this.publisher.publish(
        CHANNEL,
        JSON.stringify({ origin: this.instanceId, room, event }),
      );
    } catch (error) {
      logger.error({ err: error, room, type: event.type }, "realtime redis publish failed");
    }
  }

  attach(publisher: Redis, subscriber: Redis) {
    this.publisher = publisher;
    subscriber.subscribe(CHANNEL).catch((error: unknown) => {
      logger.error({ err: error }, "realtime subscribe failed");
    });
    subscriber.on("message", (channel, raw) => {
      if (channel !== CHANNEL) return;
      try {
        const parsed = JSON.parse(raw) as { origin?: string; room?: string; event?: RealtimeEvent };
        if (!parsed.room || !parsed.event || parsed.origin === this.instanceId) return;
        this.dispatch(parsed.room, JSON.stringify(parsed.event));
      } catch (error) {
        logger.warn({ err: error }, "realtime message ignored");
      }
    });
  }
}

export const realtime = new RealtimeHub();
