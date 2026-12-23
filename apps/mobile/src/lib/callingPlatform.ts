import type { CallPlatform } from "./callRtc";
export const nativeCallingSupported = () => false;
export function callingPlatform(): CallPlatform { throw new Error("WhatsApp Calling audio needs a supported Android build. This browser or device cannot open native call audio."); }
