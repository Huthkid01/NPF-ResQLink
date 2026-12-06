import { Redis } from "ioredis";
import { getConfig } from "../config.js";

let command: Redis | null = null;
let subscriber: Redis | null = null;
let bull: Redis | null = null;

export function getRedis(): Redis {
  command ??= new Redis(getConfig().redisUrl, { maxRetriesPerRequest: 1, lazyConnect: true });
  return command;
}

export function getSubscriber(): Redis {
  subscriber ??= new Redis(getConfig().redisUrl, { maxRetriesPerRequest: 1, lazyConnect: true });
  return subscriber;
}

export function getBullConnection(): Redis {
  bull ??= new Redis(getConfig().redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: true,
  });
  return bull;
}

export async function connectRedis(): Promise<void> {
  await Promise.all([getRedis().connect(), getSubscriber().connect(), getBullConnection().connect()]);
}

export async function closeRedis(): Promise<void> {
  await Promise.all([command?.quit(), subscriber?.quit(), bull?.quit()]);
  command = null;
  subscriber = null;
  bull = null;
}
