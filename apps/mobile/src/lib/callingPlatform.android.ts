import { PARTNER_APP_BRAND } from "./appBrand";
import { NativeModules, PermissionsAndroid } from "react-native";
import type { MediaStream, MediaStreamTrack, RTCPeerConnection } from "react-native-webrtc";
import type { CallPeer, CallPlatform, CallStream } from "./callRtc";

export const nativeCallingSupported = () => Boolean(NativeModules.WebRTCModule);
export function callingPlatform(): CallPlatform {
  if (!nativeCallingSupported()) throw new Error("Install a supported Android build to use WhatsApp Calling audio.");
  // Lazy loading lets older development clients render the app without this native module.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- must not load an unavailable native module at app startup
  const rtc = require("react-native-webrtc") as typeof import("react-native-webrtc");
  const streams = new WeakMap<CallStream, MediaStream>();
  return {
    async requestMicrophone() {
      if (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) return;
      const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, { title: "Answer WhatsApp call", message: `${PARTNER_APP_BRAND?.appName ?? "Nexa Flow"} uses your microphone only while you answer this audio call.`, buttonPositive: "Continue", buttonNegative: "Cancel" });
      if (result !== PermissionsAndroid.RESULTS.GRANTED) throw new Error("Microphone permission is required. You can enable it in Android app settings.");
    },
    async getMicrophone() {
      const stream = await rtc.mediaDevices.getUserMedia({ audio: true, video: false });
      const wrapped: CallStream = { audioTracks: () => stream.getAudioTracks(), release: () => stream.release() };
      streams.set(wrapped, stream); return wrapped;
    },
    peer(iceServers) {
      const peer: RTCPeerConnection = new rtc.RTCPeerConnection({ iceServers, bundlePolicy: "max-bundle" });
      const names = { connection: "connectionstatechange", gathering: "icegatheringstatechange", track: "track" } as const;
      const wrapped: CallPeer = {
        connectionState: () => peer.connectionState,
        gatheringState: () => peer.iceGatheringState,
        answerSdp: () => peer.localDescription?.sdp,
        remoteTracks: () => peer.getReceivers().map(receiver => receiver.track).filter((track): track is MediaStreamTrack => track?.kind === "audio"),
        addStream(stream) { const native = streams.get(stream); if (!native) throw new Error("Microphone stream is unavailable."); for (const track of native.getAudioTracks()) peer.addTrack(track, native); },
        setOffer: async sdp => { await peer.setRemoteDescription({ type: "offer", sdp }); },
        createAnswer: async () => { await peer.setLocalDescription(await peer.createAnswer()); },
        listen(kind, handler) { const name = names[kind]; peer.addEventListener(name, handler); return () => peer.removeEventListener(name, handler); },
        close: () => peer.close(),
      };
      return wrapped;
    },
  };
}
