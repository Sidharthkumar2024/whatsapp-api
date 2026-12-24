import { expect, test, type Page } from "@playwright/test";
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }, permissions: ["microphone"] });

/** Meta and the customer's phone are played by a second audio peer in the same page. */
async function fixture(page: Page, origin: string, options: { allowed?: boolean; answers?: boolean } = {}) {
  const state = { allowed: options.allowed ?? true, status: "", endReason: null as string | null, answer: null as unknown, actions: [] as string[], polls: 0 };
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", `header.${btoa(JSON.stringify({ userId: "agent", tenantId: "business", role: "AGENT", exp: Math.floor(Date.now() / 1000) + 3600 }))}.signature`);
    localStorage.setItem("nx_refresh", "fixture-refresh-token");
    const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => { const stream = await getMedia(constraints); Object.assign(window, { micTracks: stream.getTracks() }); return stream; };
  });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const call = { id: "out-1", direction: "OUTBOUND", numberId: "n1", caller: "Asha", status: state.status, endReason: state.endReason, claimedByMe: true, createdAt: new Date().toISOString(), connectedAt: null, endedAt: null, durationSeconds: null };
    let data: unknown = null;
    if (path === "/api/v1/auth/me") data = { user: { id: "agent", tenantId: "business", role: "AGENT", name: "Calling Agent", email: "calling@example.test" } };
    if (path === "/api/v1/conversations") data = [];
    if (path === "/api/v1/notifications/unread-count") data = { count: 0 };
    if (path.endsWith("whatsapp-calls/discovery")) data = { enabled: true, iceServers: [] };
    if (path === "/api/v1/whatsapp-calls") data = { numbers: [{ id: "n1", label: "Sales" }], calls: state.status ? [call] : [] };
    if (path === "/api/v1/whatsapp-calls/out-1") data = call;
    if (path.endsWith("/conversations/chat-1/permission")) {
      if (request.method() === "POST") { state.actions.push("ask"); data = { asked: true }; }
      else data = { canCall: state.allowed, canAsk: !state.allowed, allowed: state.allowed, expiresAt: null, message: state.allowed ? "This customer can be called now." : "Ask this customer to allow WhatsApp calls first." };
    }
    if (path.endsWith("/conversations/chat-1/start")) {
      state.actions.push("start"); state.status = "DIALING";
      state.answer = await page.evaluate(async sdp => {
        const context = new AudioContext(), source = context.createOscillator(), output = context.createMediaStreamDestination();
        source.connect(output); source.start();
        const peer = new RTCPeerConnection({ iceServers: [] });
        await peer.setRemoteDescription({ type: "offer", sdp });
        output.stream.getTracks().forEach(track => peer.addTrack(track, output.stream));
        await peer.setLocalDescription(await peer.createAnswer());
        await new Promise<void>(resolve => { const done = () => { if (peer.iceGatheringState === "complete") resolve(); }; peer.onicegatheringstatechange = done; done(); });
        Object.assign(window, { remotePeer: peer });
        return { type: "answer", sdp: peer.localDescription!.sdp };
      }, request.postDataJSON().offer);
      data = { id: "out-1", claimToken: "a".repeat(43) };
    }
    if (path.endsWith("/out-1/progress")) {
      state.polls += 1;
      if (state.polls === 4) { if (options.answers === false) { state.status = "REJECTED"; state.endReason = "customer_declined"; } else state.status = "CONNECTED"; }
      data = { status: state.status, endReason: state.endReason, answer: state.answer };
    }
    if (path.endsWith("/heartbeat")) data = { active: true };
    if (path.endsWith("/end")) { state.actions.push("end"); if (state.status === "CONNECTED" || state.status === "DIALING") state.status = "ENDED"; data = { ended: true }; }
    return route.fulfill({ headers, json: { success: true, data } });
  });
  await page.goto("/agent/home");
  await expect(page.getByRole("button", { name: "Open WhatsApp calls", exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("nexaflow:start-whatsapp-call", { detail: { conversationId: "chat-1", name: "Asha" } })));
  return { state, panel: page.getByRole("region", { name: "WhatsApp calls", exact: true }) };
}
const mic = (page: Page) => page.evaluate(() => (window as unknown as { micTracks: MediaStreamTrack[] }).micTracks.map(track => track.readyState === "live" ? track.enabled : "ended"));

test("calls a customer: silent while ringing, live after they answer, off after hang-up", async ({ page, baseURL }) => {
  const { state, panel } = await fixture(page, new URL(baseURL!).origin);
  await panel.getByRole("button", { name: "Call now", exact: true }).click();
  await expect(panel.getByText(/Ringing — waiting for them to answer/)).toBeVisible();
  expect(await mic(page)).toEqual([false]);
  await expect(panel.getByRole("status").filter({ hasText: "Connected" })).toBeVisible({ timeout: 20_000 });
  expect(await mic(page)).toEqual([true]);
  await panel.getByRole("button", { name: "Hang up", exact: true }).click();
  await expect.poll(() => state.actions).toEqual(["start", "end"]);
  expect(await mic(page)).toEqual(["ended"]);
});

test("says when the customer declines and closes the microphone", async ({ page, baseURL }) => {
  const { panel } = await fixture(page, new URL(baseURL!).origin, { answers: false });
  await panel.getByRole("button", { name: "Call now", exact: true }).click();
  await expect(panel.getByRole("alert")).toHaveText("Asha declined the call.", { timeout: 15_000 });
  expect(await mic(page)).toEqual(["ended"]);
  await expect(panel.getByRole("button", { name: "Call now", exact: true })).toBeVisible();
});

test("asks for permission before the first call and never opens the microphone", async ({ page, baseURL }) => {
  const { state, panel } = await fixture(page, new URL(baseURL!).origin, { allowed: false });
  await expect(panel.getByRole("button", { name: "Call now", exact: true })).toHaveCount(0);
  await panel.getByRole("button", { name: "Ask permission", exact: true }).click();
  await expect(panel.getByText("Request sent. You can call once they allow it.", { exact: true })).toBeVisible();
  expect(state.actions).toEqual(["ask"]);
  expect(await page.evaluate(() => "micTracks" in window)).toBe(false);
  state.allowed = true;
  await panel.getByRole("button", { name: "Check again", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Call now", exact: true })).toBeVisible();
});
