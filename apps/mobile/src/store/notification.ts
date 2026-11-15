import { create } from "zustand";

export interface ForegroundNotice {
  title: string;
  body: string;
  conversationId?: string;
}

interface NotificationState {
  notice: ForegroundNotice | null;
  show: (notice: ForegroundNotice) => void;
  clear: () => void;
}

let dismissTimer: ReturnType<typeof setTimeout> | null = null;

export const useNotification = create<NotificationState>((set) => ({
  notice: null,
  show: (notice) => {
    if (dismissTimer) clearTimeout(dismissTimer);
    set({ notice });
    dismissTimer = setTimeout(() => set({ notice: null }), 5000);
  },
  clear: () => {
    if (dismissTimer) clearTimeout(dismissTimer);
    dismissTimer = null;
    set({ notice: null });
  },
}));
