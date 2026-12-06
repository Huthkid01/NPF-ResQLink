import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { RoleKey } from "@resqlink/shared";

export type AccessClaims = {
  sub: string;
  tid: string | null;
  role: RoleKey;
  sid: string | null;
  uid: string | null;
};

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function incidentReference(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(6);
  let code = "";
  for (let index = 0; index < 6; index += 1) {
    const byte = bytes[index] ?? 0;
    code += alphabet[byte % alphabet.length];
  }
  return `RQ-${code}`;
}

export async function signAccessToken(
  claims: AccessClaims,
  secret: string,
  ttlSeconds: number,
): Promise<string> {
  return new SignJWT({
    tid: claims.tid,
    role: claims.role,
    sid: claims.sid,
    uid: claims.uid,
    typ: "access",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(new TextEncoder().encode(secret));
}

export async function verifyAccessToken(token: string, secret: string): Promise<AccessClaims> {
  const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
    algorithms: ["HS256"],
  });
  if (payload.typ !== "access" || typeof payload.sub !== "string" || typeof payload.role !== "string") {
    throw new Error("Invalid access token");
  }
  return {
    sub: payload.sub,
    tid: typeof payload.tid === "string" ? payload.tid : null,
    role: payload.role as RoleKey,
    sid: typeof payload.sid === "string" ? payload.sid : null,
    uid: typeof payload.uid === "string" ? payload.uid : null,
  };
}
