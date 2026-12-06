import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { z } from "zod";

for (const path of [resolve(process.cwd(), ".env"), resolve(process.cwd(), "../../.env")]) {
  if (existsSync(path)) loadEnv({ path, override: false });
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_NAME: z.string().min(2).max(40).default("NPF ResQLink"),
  API_HOST: z.string().default("0.0.0.0"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  COOKIE_SECRET: z.string().min(32),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().positive().default(60 * 60 * 24 * 7),
  CORS_ORIGIN: z.string().min(1).default("http://localhost:5173"),
  COOKIE_SECURE: z.enum(["true", "false"]).optional(),
  SIMULATION_MODE: z.enum(["true", "false"]).default("true"),
  WORKER_ENABLED: z.enum(["true", "false"]).default("true"),
  LOG_LEVEL: z.string().default("info"),
  SMS_PROVIDER: z.enum(["none", "http"]).default("none"),
  SMS_HTTP_URL: z.string().optional().or(z.literal("")),
  SMS_HTTP_TOKEN: z.string().optional().or(z.literal("")),
  WEB_PUSH_PUBLIC_KEY: z.string().optional().or(z.literal("")),
  WEB_PUSH_PRIVATE_KEY: z.string().optional().or(z.literal("")),
  WEB_PUSH_SUBJECT: z.string().optional().or(z.literal("")),
  GEOAPIFY_API_KEY: z.string().optional().or(z.literal("")),
});

export type AppConfig = {
  nodeEnv: "development" | "test" | "production";
  appName: string;
  apiHost: string;
  apiPort: number;
  databaseUrl: string;
  redisUrl: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  cookieSecret: string;
  accessTtlSeconds: number;
  refreshTtlSeconds: number;
  corsOrigin: string;
  cookieSecure: boolean;
  simulationMode: boolean;
  workerEnabled: boolean;
  logLevel: string;
  smsProvider: "none" | "http";
  smsHttpUrl: string | null;
  smsHttpToken: string | null;
  webPushPublicKey: string | null;
  webPushPrivateKey: string | null;
  webPushSubject: string | null;
  geoapifyApiKey: string | null;
  isProd: boolean;
};

let cached: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join(".") || "env").join(", ");
    throw new Error(`Invalid environment configuration: ${fields}`);
  }
  const env = parsed.data;
  cached = {
    nodeEnv: env.NODE_ENV,
    appName: env.APP_NAME,
    apiHost: env.API_HOST,
    apiPort: env.API_PORT,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
    jwtAccessSecret: env.JWT_ACCESS_SECRET,
    jwtRefreshSecret: env.JWT_REFRESH_SECRET,
    cookieSecret: env.COOKIE_SECRET,
    accessTtlSeconds: env.JWT_ACCESS_TTL_SECONDS,
    refreshTtlSeconds: env.JWT_REFRESH_TTL_SECONDS,
    corsOrigin: env.CORS_ORIGIN,
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === "true" : env.NODE_ENV === "production",
    simulationMode: env.SIMULATION_MODE === "true",
    workerEnabled: env.WORKER_ENABLED === "true",
    logLevel: env.LOG_LEVEL,
    smsProvider: env.SMS_PROVIDER,
    smsHttpUrl: env.SMS_HTTP_URL || null,
    smsHttpToken: env.SMS_HTTP_TOKEN || null,
    webPushPublicKey: env.WEB_PUSH_PUBLIC_KEY || null,
    webPushPrivateKey: env.WEB_PUSH_PRIVATE_KEY || null,
    webPushSubject: env.WEB_PUSH_SUBJECT || null,
    geoapifyApiKey: env.GEOAPIFY_API_KEY || null,
    isProd: env.NODE_ENV === "production",
  };
  return cached;
}
