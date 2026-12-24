/** Audio-only browser transport. SDP stays in memory and is sent only to our authenticated call API. */
export type CallPhase = "microphone" | "connecting" | "ringing" | "connected" | "ended";
export interface CallTransport {
  claim(): Promise<{ claimToken: string; offer: RTCSessionDescriptionInit }>;
  preAccept(token: string, answer: string): Promise<unknown>;
  accept(token: string): Promise<{ status: string }>;
  heartbeat(token: string): Promise<unknown>;
  end(token: string): Promise<unknown>;
  /** Outgoing calls only (ADR-138). */
  start?(offer: string): Promise<{ claimToken: string }>;
  progress?(token: string): Promise<{ status: string; answer: RTCSessionDescriptionInit | null }>;
}
const OUTGOING_LIMIT_MS = 95_000;
export class WhatsAppCallRtc {
  private stream?: MediaStream;
  private peer?: RTCPeerConnection;
  private token?: string;
  private stopped = false;
  private heartbeat?: ReturnType<typeof setInterval>;
  private pendingWaits = new Set<() => void>();
  private confirmed = false;
  constructor(private api: CallTransport, private audio: HTMLAudioElement, private iceServers: RTCIceServer[], private state: (phase: CallPhase) => void) {}
  private assertActive() { if (this.stopped) throw new Error("Call setup cancelled."); }
  private async waitFor(check: () => boolean, event: "icegatheringstatechange" | "connectionstatechange", timeout: number) {
    this.assertActive();
    if (check()) return;
    const peer = this.peer!;
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => { clearTimeout(timer); peer.removeEventListener(event, changed); this.pendingWaits.delete(cancel); };
      const cancel = () => { cleanup(); reject(new Error("Call setup cancelled.")); };
      const changed = () => {
        if (check()) { cleanup(); resolve(); }
        else if (["failed", "closed"].includes(peer.connectionState)) { cleanup(); reject(new Error("The audio connection failed.")); }
      };
      const timer = setTimeout(() => { cleanup(); reject(new Error("The audio connection timed out.")); }, timeout);
      this.pendingWaits.add(cancel); peer.addEventListener(event, changed); changed();
    });
  }
  private async openMicrophone() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) throw new Error("Calling needs a supported browser on HTTPS and microphone access.");
    this.state("microphone");
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    this.stream.getAudioTracks().forEach(track => { track.enabled = false; });
    this.assertActive();
  }
  private startHeartbeat() {
    this.heartbeat = setInterval(() => { void this.api.heartbeat(this.token!).catch(() => { void this.end(); }); }, 10_000);
  }
  private openPeer() {
    this.audio.muted = true;
    const peer = new RTCPeerConnection({ iceServers: this.iceServers, bundlePolicy: "max-bundle" });
    this.peer = peer;
    peer.ontrack = event => { this.audio.srcObject = event.streams[0] ?? new MediaStream([event.track]); };
    peer.onconnectionstatechange = () => { if (this.confirmed && ["failed", "closed"].includes(peer.connectionState)) void this.end(); };
    for (const track of this.stream!.getAudioTracks()) peer.addTrack(track, this.stream!);
    return peer;
  }
  private async openAudio() {
    this.confirmed = true;
    this.stream!.getAudioTracks().forEach(track => { track.enabled = true; });
    this.audio.muted = false;
    await this.audio.play().catch(() => undefined); // UI retains a Play audio fallback for autoplay policy.
  }
  private pause(ms: number) {
    return new Promise<void>((resolve, reject) => {
      const done = () => { clearTimeout(timer); this.pendingWaits.delete(cancel); };
      const cancel = () => { done(); reject(new Error("Call setup cancelled.")); };
      const timer = setTimeout(() => { done(); resolve(); }, ms);
      this.pendingWaits.add(cancel);
    });
  }
  /** Call the customer: send our offer, wait for Meta's answer, then for the customer to pick up. */
  async dial() {
    const { start, progress } = this.api;
    if (!start || !progress) throw new Error("Outgoing calls are not available.");
    try {
      await this.openMicrophone();
      this.state("connecting");
      const peer = this.openPeer();
      await peer.setLocalDescription(await peer.createOffer());
      await this.waitFor(() => peer.iceGatheringState === "complete", "icegatheringstatechange", 10_000);
      const offer = peer.localDescription?.sdp;
      if (!offer) throw new Error("The browser did not produce an audio offer.");
      this.token = (await start(offer)).claimToken;
      this.assertActive();
      this.startHeartbeat();
      const deadline = Date.now() + OUTGOING_LIMIT_MS;
      let answered = false;
      for (;;) {
        const current = await progress(this.token);
        this.assertActive();
        if (current.answer && !answered) {
          answered = true;
          await peer.setRemoteDescription(current.answer);
          this.state("ringing");
        }
        if (current.status === "CONNECTED" && answered) break;
        if (!["DIALING", "CONNECTED"].includes(current.status) || Date.now() > deadline) throw new Error("The call did not connect.");
        await this.pause(1_000);
      }
      await this.waitFor(() => peer.connectionState === "connected", "connectionstatechange", 15_000);
      this.assertActive();
      await this.openAudio();
      this.state("connected");
    } catch (error) {
      await this.end();
      throw error;
    }
  }
  async answer() {
    try {
      await this.openMicrophone();
      const claim = await this.api.claim();
      this.token = claim.claimToken;
      this.assertActive();
      this.state("connecting");
      this.startHeartbeat();
      const peer = this.openPeer();
      await peer.setRemoteDescription(claim.offer);
      this.assertActive();
      await peer.setLocalDescription(await peer.createAnswer());
      await this.waitFor(() => peer.iceGatheringState === "complete", "icegatheringstatechange", 10_000);
      this.assertActive();
      const answer = peer.localDescription?.sdp;
      if (!answer) throw new Error("The browser did not produce an audio answer.");
      await this.api.preAccept(this.token, answer);
      await this.waitFor(() => peer.connectionState === "connected", "connectionstatechange", 15_000);
      this.assertActive();
      // Only our server's confirmed Meta success can make a call connected/unmute media.
      const accepted = await this.api.accept(this.token);
      this.assertActive();
      if (accepted.status !== "CONNECTED") throw new Error("Meta did not confirm this call.");
      this.state("connected");
      await this.openAudio();
    } catch (error) {
      await this.end();
      throw error;
    }
  }
  mute(muted: boolean) {
    if (!this.confirmed || this.stopped) return;
    this.stream?.getAudioTracks().forEach(track => { track.enabled = !muted; });
  }
  /** Stop local audio synchronously, including while a provider request is in flight. */
  closeLocal() {
    this.stopped = true; this.confirmed = false;
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const cancel of this.pendingWaits) cancel();
    this.pendingWaits.clear();
    this.stream?.getTracks().forEach(track => track.stop());
    this.peer?.close(); this.audio.pause(); this.audio.srcObject = null;
    this.state("ended");
  }
  async end() {
    const token = this.token;
    this.closeLocal();
    if (!token) return true;
    try { const result = await this.api.end(token); return Boolean(result && typeof result === "object" && "ended" in result && result.ended === true); }
    catch { return false; }
  }
}
