import type { FastifyReply } from "fastify";
import type { AppConfig } from "../../config.js";

export const REFRESH_COOKIE = "resqlink_refresh";

export function setRefreshCookie(reply: FastifyReply, token: string, config: AppConfig) {
  reply.setCookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "lax",
    path: "/api/v1/auth",
    maxAge: config.refreshTtlSeconds,
  });
}

export function clearRefreshCookie(reply: FastifyReply, config: AppConfig) {
  reply.clearCookie(REFRESH_COOKIE, {
    path: "/api/v1/auth",
    secure: config.cookieSecure,
    sameSite: "lax",
  });
}
