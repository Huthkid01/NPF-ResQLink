import { describe, expect, it } from "vitest";
import { csvEscape, toCsv } from "../src/lib/csv.js";
import { hashToken, incidentReference, signAccessToken, verifyAccessToken } from "../src/lib/tokens.js";
import { hashPassword, verifyPassword } from "../src/lib/password.js";
import { RealtimeHub } from "../src/realtime/hub.js";
import { commandIntegrationStatus } from "../src/modules/integrations/command.js";

const SECRET = "test-only-access-secret-32-characters";

describe("tokens and references", () => {
  it("round-trips an access token and rejects the wrong secret", async () => {
    const token = await signAccessToken(
      { sub: "user-1", tid: "tenant-1", role: "dispatcher", sid: "station-1", uid: null },
      SECRET,
      60,
    );
    await expect(verifyAccessToken(token, SECRET)).resolves.toMatchObject({
      sub: "user-1",
      tid: "tenant-1",
      role: "dispatcher",
      sid: "station-1",
      uid: null,
    });
    await expect(verifyAccessToken(token, "another-test-secret-that-is-long-enough")).rejects.toThrow();
  });

  it("hashes tracking tokens without keeping the raw value", () => {
    const hash = hashToken("raw-token");
    expect(hash).toHaveLength(64);
    expect(hash).not.toContain("raw-token");
  });

  it("builds unambiguous incident references", () => {
    const samples = new Set<string>();
    for (let index = 0; index < 200; index += 1) samples.add(incidentReference());
    expect(samples.size).toBe(200);
    for (const reference of samples) {
      expect(reference).toMatch(/^RQ-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    }
  });
});

describe("passwords", () => {
  it("verifies an Argon2id hash and rejects a wrong password", async () => {
    const hash = await hashPassword("SimDemo-2026-Ng");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    await expect(verifyPassword(hash, "SimDemo-2026-Ng")).resolves.toBe(true);
    await expect(verifyPassword(hash, "wrong-password")).resolves.toBe(false);
  });
});

describe("exports and realtime", () => {
  it("escapes csv formulas and quotes", () => {
    expect(toCsv(["name"], [["=1+1"], ['say "hi"']])).toBe("name\n'=1+1\n\"say \"\"hi\"\"\"\n");
    expect(csvEscape(null)).toBe("");
  });

  it("delivers a local realtime event to the joined room only", async () => {
    const hub = new RealtimeHub();
    const tenantMessages: string[] = [];
    const otherMessages: string[] = [];
    hub.join("tenant:1", { send: (data) => tenantMessages.push(data) });
    hub.join("tenant:2", { send: (data) => otherMessages.push(data) });
    await hub.publish("tenant:1", { type: "incident.created", data: { id: "incident-1" } });
    expect(JSON.parse(tenantMessages[0] ?? "{}")).toMatchObject({ type: "incident.created" });
    expect(otherMessages).toHaveLength(0);
  });
});

describe("command integration boundary", () => {
  it("describes simulation and refuses to pretend an authorized connection exists", () => {
    expect(commandIntegrationStatus(true)).toMatchObject({ mode: "simulation", connected: false });
    expect(commandIntegrationStatus(false)).toMatchObject({ mode: "authorized", connected: false });
    expect(commandIntegrationStatus(false).description).toMatch(/not configured/i);
  });
});
