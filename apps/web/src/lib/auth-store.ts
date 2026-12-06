import { create } from "zustand";
import type { RoleKey } from "@resqlink/shared";

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  role: RoleKey;
  tenantId: string | null;
  tenantName: string | null;
  stationId: string | null;
  unitId: string | null;
  permissions: string[];
};

type AuthState = {
  accessToken: string | null;
  user: SessionUser | null;
  ready: boolean;
  setSession: (accessToken: string, user: SessionUser) => void;
  clear: () => void;
  setReady: (ready: boolean) => void;
};

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  ready: false,
  setSession: (accessToken, user) => set({ accessToken, user, ready: true }),
  clear: () => set({ accessToken: null, user: null, ready: true }),
  setReady: (ready) => set({ ready }),
}));

export function can(user: SessionUser | null | undefined, permission: string): boolean {
  return Boolean(user?.permissions.includes(permission));
}
