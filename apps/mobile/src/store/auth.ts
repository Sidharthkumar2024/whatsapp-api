// Global auth state for the mobile app. Wraps tokenStore + the /me endpoint
// so screens can read `user` synchronously and call `hydrate()` once on
// startup to determine which root route to send the user to.

import { create } from "zustand";
import {
  ApiClientError,
  fetchMe,
  login as apiLogin,
  logout as apiLogout,
  tokenStore,
  type AuthUser,
} from "../lib/api";
import { disconnectSocket } from "../lib/socket";

interface AuthState {
  user: AuthUser | null;
  hydrating: boolean;
  signingIn: boolean;
  error: string | null;
  twoFactorRequired: boolean;
  hydrate: () => Promise<void>;
  signIn: (email: string, password: string, twoFactorCode?: string) => Promise<boolean>;
  signOut: () => Promise<void>;
}

export const useAuth = create<AuthState>((set) => ({
  user: null,
  hydrating: true,
  signingIn: false,
  error: null,
  twoFactorRequired: false,

  // Called once from the root layout on app boot. If we have an access
  // token, hit /me to validate it and pull the user record; otherwise we
  // stay unauthenticated and the index screen will redirect to /login.
  hydrate: async () => {
    set({ hydrating: true, error: null });
    try {
      const token = await tokenStore.getAccess();
      if (!token) {
        set({ user: null });
        return;
      }
      const me = await fetchMe();
      set({ user: me });
      if (!me) await tokenStore.clear();
    } catch {
      set({ user: null });
    } finally {
      set({ hydrating: false });
    }
  },

  signIn: async (email, password, twoFactorCode) => {
    set({ signingIn: true, error: null });
    try {
      const result = await apiLogin(email, password, twoFactorCode);
      set({ user: result.user, twoFactorRequired: false });
      return true;
    } catch (err) {
      const twoFactorRequired =
        err instanceof ApiClientError && err.code === "TWO_FACTOR_REQUIRED";
      set({
        error: (err as Error).message || "Login failed",
        twoFactorRequired,
      });
      return false;
    } finally {
      set({ signingIn: false });
    }
  },

  signOut: async () => {
    disconnectSocket();
    set({ user: null, twoFactorRequired: false, error: null });
    await apiLogout();
  },
}));
