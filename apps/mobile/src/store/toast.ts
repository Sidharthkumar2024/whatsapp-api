import { create } from "zustand";

interface ToastState { message: { id: number; text: string } | null; show: (text: string) => void; clear: () => void }
let timer: ReturnType<typeof setTimeout> | null = null;
let count = 0;

/** A short confirmation that something worked. Errors stay on their screen instead. */
export const useToast = create<ToastState>((set) => ({
  message: null,
  show: (text) => {
    if (timer) clearTimeout(timer);
    count += 1;
    set({ message: { id: count, text } });
    timer = setTimeout(() => set({ message: null }), 2600);
  },
  clear: () => { if (timer) clearTimeout(timer); timer = null; set({ message: null }); },
}));
