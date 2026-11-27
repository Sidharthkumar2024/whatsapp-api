export type NativeCallPhase = "microphone" | "connecting" | "connected" | "ended";
export interface CallTrack { enabled: boolean; stop(): void }
export interface CallStream { audioTracks(): CallTrack[]; release(): void }
export interface CallPeer {
  connectionState(): string;
  gatheringState(): string;
  answerSdp(): string | undefined;
  remoteTracks(): CallTrack[];
  addStream(stream: CallStream): void;
  setOffer(sdp: string): Promise<void>;
  createAnswer(): Promise<void>;
  listen(kind: "connection" | "gathering" | "track", handler: () => void): () => void;
  close(): void;
}
export interface CallPlatform {
  requestMicrophone(): Promise<void>;
  getMicrophone(): Promise<CallStream>;
  peer(iceServers: { urls: string | string[]; username?: string; credential?: string }[]): CallPeer;
}
export interface NativeCallApi {
  claim(): Promise<{ claimToken: string; offer: { type: "offer"; sdp: string } }>;
  preAccept(token: string, answer: string): Promise<unknown>;
  accept(token: string): Promise<{ status: string }>;
  heartbeat(token: string): Promise<unknown>;
  end(token: string): Promise<{ ended: boolean }>;
}

/** Foreground audio only. Media and signalling secrets never enter persistent storage. */
export class NativeCallRtc {
  private stream?: CallStream;
  private peer?: CallPeer;
  private token?: string;
  private stopped = false;
  private confirmed = false;
  private heartbeat?: ReturnType<typeof setInterval>;
  private listeners: (() => void)[] = [];
  private waits = new Set<() => void>();
  private ending?: Promise<boolean>;
  constructor(private platform: CallPlatform, private api: NativeCallApi, private ice: Parameters<CallPlatform["peer"]>[0], private current: () => boolean, private phase: (state: NativeCallPhase) => void) {}
  private assertCurrent() { if (this.stopped || !this.current()) throw new Error("Call setup cancelled."); }
  private async wait(kind: "connection" | "gathering", predicate: () => boolean, timeout: number) {
    this.assertCurrent();
    if (predicate()) return;
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => { clearTimeout(timer); remove(); this.waits.delete(cancel); };
      const cancel = () => { cleanup(); reject(new Error("Call setup cancelled.")); };
      const check = () => {
        if (predicate()) { cleanup(); resolve(); }
        else if (["failed", "closed", "disconnected"].includes(this.peer!.connectionState())) { cleanup(); reject(new Error("The audio connection stopped.")); }
      };
      const timer = setTimeout(() => { cleanup(); reject(new Error("Audio connection timed out.")); }, timeout);
      const remove = this.peer!.listen(kind, check);
      this.waits.add(cancel); check();
    });
  }
  async answer() {
    try {
      this.assertCurrent(); this.phase("microphone");
      await this.platform.requestMicrophone(); this.assertCurrent();
      this.stream = await this.platform.getMicrophone();
      this.stream.audioTracks().forEach(track => { track.enabled = false; }); this.assertCurrent();
      const claim = await this.api.claim(); this.token = claim.claimToken; this.assertCurrent();
      this.phase("connecting");
      const peer = this.platform.peer(this.ice); this.peer = peer;
      const muteRemote = () => peer.remoteTracks().forEach(track => { track.enabled = this.confirmed && !this.stopped; });
      this.listeners.push(peer.listen("track", muteRemote));
      this.listeners.push(peer.listen("connection", () => { if (["failed", "closed", "disconnected"].includes(peer.connectionState())) void this.end(); }));
      peer.addStream(this.stream);
      await peer.setOffer(claim.offer.sdp); this.assertCurrent(); muteRemote();
      await peer.createAnswer(); this.assertCurrent();
      await this.wait("gathering", () => peer.gatheringState() === "complete", 10_000); this.assertCurrent();
      const answer = peer.answerSdp(); if (!answer) throw new Error("The phone did not produce an audio answer.");
      this.heartbeat = setInterval(() => { void this.api.heartbeat(this.token!).catch(() => { void this.end(); }); }, 10_000);
      await this.api.preAccept(this.token, answer); this.assertCurrent();
      await this.wait("connection", () => peer.connectionState() === "connected", 15_000); this.assertCurrent();
      const accepted = await this.api.accept(this.token); this.assertCurrent();
      if (accepted.status !== "CONNECTED") throw new Error("Meta did not confirm this call.");
      this.confirmed = true;
      this.stream.audioTracks().forEach(track => { track.enabled = true; }); muteRemote(); this.phase("connected");
    } catch (error) { await this.end(); throw error; }
  }
  mute(muted: boolean) { if (this.confirmed && !this.stopped) this.stream?.audioTracks().forEach(track => { track.enabled = !muted; }); }
  closeLocal() {
    const first = !this.stopped;
    this.stopped = true; this.confirmed = false;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.listeners.splice(0).forEach(remove => remove());
    for (const cancel of this.waits) cancel(); this.waits.clear();
    this.stream?.audioTracks().forEach(track => track.stop());
    this.peer?.remoteTracks().forEach(track => { track.enabled = false; });
    this.peer?.close(); this.stream?.release(); this.peer = undefined; this.stream = undefined;
    if (first) this.phase("ended");
  }
  async end(): Promise<boolean> {
    this.closeLocal();
    if (!this.token) return true;
    if (!this.ending) { const token = this.token; this.ending = Promise.resolve().then(() => this.api.end(token)).then(result => result.ended === true).catch(() => false); }
    return this.ending;
  }
}
