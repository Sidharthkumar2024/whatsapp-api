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
  authSession,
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

let authIntent = 0;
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
    const intent = ++authIntent, generation = authSession.generation();
    const current = () => intent === authIntent && generation === authSession.generation();
    set({ hydrating: true, error: null });
    try {
      const token = await tokenStore.getAccess();
      if (!current()) return;
      if (!token) {
        set({ user: null });
        return;
      }
      const me = await fetchMe();
      if (!current()) return;
      set({ user: me });
      if (!me) await tokenStore.clear();
    } catch {
      if (current()) set({ user: null });
    } finally {
      if (intent === authIntent) set({ hydrating: false });
    }
  },

  signIn: async (email, password, twoFactorCode) => {
    const intent = ++authIntent;
    disconnectSocket();
    set({ user: null, hydrating: false, signingIn: true, error: null });
    try {
      const result = await apiLogin(email, password, twoFactorCode);
      if (intent !== authIntent || result.sessionGeneration !== authSession.generation()) return false;
      set({ user: result.user, twoFactorRequired: false });
      return true;
    } catch (err) {
      if (intent !== authIntent) return false;
      const twoFactorRequired =
        err instanceof ApiClientError && err.code === "TWO_FACTOR_REQUIRED";
      set({
        error: (err as Error).message || "Login failed",
        twoFactorRequired,
      });
      return false;
    } finally {
      if (intent === authIntent) set({ signingIn: false });
    }
  },

  signOut: async () => {
    ++authIntent;
    disconnectSocket();
    set({ user: null, hydrating: false, signingIn: false, twoFactorRequired: false, error: null });
    await apiLogout();
  },
}));
