export type DeliveryAttempt = {
  ok: boolean;
  status: "published" | "failed";
  provider: string;
  detail: string;
};

/** A failed provider response is never reported as a sent SMS. */
export function smsAttempt(provider: "none" | "http", httpStatus: number | null): DeliveryAttempt {
  if (provider !== "http") {
    return { ok: false, status: "failed", provider: "not_configured", detail: "No SMS provider is configured. No SMS was sent." };
  }
  if (httpStatus == null) {
    return { ok: false, status: "failed", provider: "http", detail: "The SMS provider could not be reached. No SMS was sent." };
  }
  if (httpStatus < 200 || httpStatus >= 300) {
    return { ok: false, status: "failed", provider: "http", detail: `The SMS provider rejected the message (${httpStatus}). No SMS was sent.` };
  }
  return { ok: true, status: "published", provider: "http", detail: "The SMS provider accepted the message." };
}

/** Push acceptance is not a dispatcher acknowledgement. */
export function webPushAttempt(configured: boolean, subscriptions: number, senderOk: boolean | null): DeliveryAttempt {
  if (!configured) {
    return { ok: false, status: "failed", provider: "not_configured", detail: "Web Push is not configured. No push was sent." };
  }
  if (subscriptions === 0) {
    return { ok: false, status: "failed", provider: "web_push", detail: "This account has no browser push subscription. No push was sent." };
  }
  if (senderOk !== true) {
    return { ok: false, status: "failed", provider: "web_push", detail: "The push service did not accept the notification. No push was sent." };
  }
  return {
    ok: true,
    status: "published",
    provider: "web_push",
    detail: "The push service accepted the notification. This is not a dispatcher acknowledgement.",
  };
}

export function smsGatewayLabel(provider: "none" | "http", url: string | null): "not_configured" | "http_adapter" {
  return provider === "http" && url ? "http_adapter" : "not_configured";
}

export function webPushGatewayLabel(publicKey: string | null, privateKey: string | null, subject: string | null): "not_configured" | "vapid_configured" {
  return publicKey && privateKey && subject ? "vapid_configured" : "not_configured";
}

export function dashboardAttempt(): DeliveryAttempt {
  return {
    ok: true,
    status: "published",
    provider: "websocket",
    detail: "Published to the dashboard channel. This is not a dispatcher acknowledgement.",
  };
}
