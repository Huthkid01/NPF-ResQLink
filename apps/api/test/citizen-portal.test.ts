import { describe, expect, it } from "vitest";
import {
  beginAttempt,
  cancellationAllowed,
  citizenMayCancel,
  interpretGeolocationError,
  isConfirmedAttempt,
  locationStatusText,
  positionFromGps,
  referencesMatch,
  resolveSeverity,
  severityChoices,
  severityForCategory,
  shouldShareLocation,
  submissionFailure,
} from "@resqlink/shared";
import { newToken } from "../src/lib/tokens.js";
import { buildApp } from "../src/app.js";

describe("GPS handling", () => {
  it("does not invent a GPS fix when permission is denied or the reading is unusable", () => {
    expect(interpretGeolocationError(1)).toBe("denied");
    expect(interpretGeolocationError(2)).toBe("unavailable");
    expect(interpretGeolocationError(3)).toBe("timeout");
    expect(locationStatusText("denied", null)).toMatch(/not captured/i);
    expect(locationStatusText("granted", null)).not.toMatch(/captured/i);
    expect(positionFromGps({ latitude: Number.NaN, longitude: 3 })).toBeNull();
    expect(positionFromGps({ latitude: 120, longitude: 3 })).toBeNull();
    const fix = positionFromGps({ latitude: 6.5, longitude: 3.3, accuracy: 12, timestamp: Date.parse("2026-12-06T08:00:00.000Z") });
    expect(fix).toMatchObject({ source: "gps", accuracyMeters: 12, latitude: 6.5 });
  });

  it("throttles live updates and keeps a map pin distinct from GPS", () => {
    expect(shouldShareLocation(null, 1_000)).toBe(true);
    expect(shouldShareLocation({ at: 1_000 }, 10_000)).toBe(false);
    expect(shouldShareLocation({ at: 1_000 }, 16_000)).toBe(true);
    expect(locationStatusText("denied", {
      latitude: 6.5,
      longitude: 3.3,
      recordedAt: "2026-12-06T08:00:00.000Z",
      source: "pin",
    })).toMatch(/not a GPS reading/);
  });
});

describe("submission and network failure", () => {
  it("does not mark a report received when the network or service fails", () => {
    expect(submissionFailure(null)).toMatchObject({ received: false });
    expect(submissionFailure(0).message).toMatch(/not confirmed/i);
    expect(submissionFailure(503).message).toMatch(/not accepted/i);
    expect(submissionFailure(500).message).not.toMatch(/police have received/i);
  });

  it("reuses an unfinished attempt and keeps a confirmed tracking token", () => {
    const first = beginAttempt(null, true);
    const retry = beginAttempt(first, true);
    expect(retry.clientRequestId).toBe(first.clientRequestId);
    expect(isConfirmedAttempt(first)).toBe(false);
    const saved = { ...first, reference: "RQ-ABC234", trackingToken: "token-value" };
    expect(isConfirmedAttempt(saved)).toBe(true);
    expect(beginAttempt(saved, false).clientRequestId).not.toBe(saved.clientRequestId);
  });
});

describe("incident tracking safeguards", () => {
  it("uses a high-entropy tracking token and citizen-facing cancellation checks", () => {
    const token = newToken();
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(token).not.toMatch(/^\d+$/);
    expect(severityForCategory("kidnapping")).toBe("critical");
    expect(severityForCategory("suspicious_activity")).toBe("medium");
    expect(resolveSeverity("assault", "low")).toBe("high");
    expect(severityChoices("medical_emergency")).toEqual(["critical"]);
    expect(cancellationAllowed("dispatched")).toBe(false);
    expect(citizenMayCancel("reported", "RQ-ABC234", "rq-abc234")).toBe(true);
    expect(referencesMatch("RQ-ABC234", "WRONG")).toBe(false);
    expect(citizenMayCancel("en_route", "RQ-ABC234", "RQ-ABC234")).toBe(false);
  });

  it("rejects an incomplete SOS and a cancellation without the reference", async () => {
    const app = await buildApp();
    const sos = await app.inject({
      method: "POST",
      url: "/api/v1/incidents/sos",
      payload: { category: "kidnapping", phone: "08030000006" },
    });
    expect(sos.statusCode).toBe(400);
    expect(sos.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });

    const cancel = await app.inject({
      method: "POST",
      url: `/api/v1/incidents/track/${"a".repeat(40)}/cancel`,
      payload: { reason: "false_alarm" },
    });
    expect(cancel.statusCode).toBe(400);
    const located = await app.inject({
      method: "POST",
      url: `/api/v1/incidents/track/${"b".repeat(40)}/location`,
      payload: { latitude: 95, longitude: 3 },
    });
    expect(located.statusCode).toBe(400);
    await app.close();
  });
});
