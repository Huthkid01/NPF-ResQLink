import type { StoredAttempt } from "@resqlink/shared";

const KEY = "resqlink.citizenAttempt";

export function readAttempt(): StoredAttempt | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAttempt;
    if (!parsed?.clientRequestId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeAttempt(attempt: StoredAttempt): void {
  sessionStorage.setItem(KEY, JSON.stringify(attempt));
}

export function clearAttempt(): void {
  sessionStorage.removeItem(KEY);
}
