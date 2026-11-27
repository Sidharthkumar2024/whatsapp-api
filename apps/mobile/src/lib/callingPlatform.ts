import type { CallPlatform } from "./callRtc";
export const nativeCallingSupported = () => false;
export function callingPlatform(): CallPlatform { throw new Error("Native WhatsApp calling is available in the Android development build only."); }
