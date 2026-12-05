import { expect, test, type Page } from "@playwright/test";
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }, permissions: ["microphone"] });
async function fixture(page: Page, origin: string, scenario = "success") {
  let status = "RINGING", connectedAt: string | null = null; const actions: string[] = [];
  await page.addInitScript(scenario => {
    localStorage.setItem("nx_access", `header.${btoa(JSON.stringify({ userId: "agent", tenantId: "business", role: "AGENT", exp: Math.floor(Date.now()/1000)+3600 }))}.signature`);
    localStorage.setItem("nx_refresh", "fixture-refresh-token"); localStorage.setItem("nx-theme", "dark");
    const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => { const stream = await getMedia(constraints); Object.assign(window, { micTracks: stream.getTracks() }); if (scenario === "mic-delay") await new Promise<void>(resolve => Object.assign(window,{releaseMicrophone:resolve})); return stream; };
  },scenario);
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    let data: unknown = null;
    const error = (message: string, code: number, errorCode = "CONFLICT") => route.fulfill({ status: code, headers, json: { success: false, error: { code: errorCode, message } } });
    if (url.pathname === "/api/v1/auth/me") data = { user: { id: "agent", tenantId: "business", role: "AGENT", name: "Calling Agent", email: "calling@example.test" } };
    if (url.pathname === "/api/v1/conversations") data = [];
    if (url.pathname === "/api/v1/notifications/unread-count") data = { count: 0 };
    if (url.pathname.endsWith("whatsapp-calls/discovery")) data = { enabled: scenario !== "disabled", iceServers: [] };
    if (url.pathname === "/api/v1/whatsapp-calls") data = { numbers: [{ id: "n1", label: "Sales" }], calls: [{ id: "c1", numberId: "n1", caller: "Local test caller", status, claimedByMe: status !== "RINGING", expiresAt: new Date(Date.now()+60000).toISOString(), createdAt: new Date().toISOString(), conversationId: "chat1", connectedAt, endedAt: null, durationSeconds: null }] };
    if (url.pathname.endsWith("/auth/refresh")) actions.push("auth_refresh");
    if (url.pathname.endsWith("/claim")) {
      actions.push("claim"); if (scenario === "expired") return error("Call access expired.",401,"TOKEN_EXPIRED"); if (scenario === "conflict") return error("Another agent answered this call.",409);
      status = "CLAIMED"; const sdp = await page.evaluate(() => (window as unknown as { callingOffer: string }).callingOffer);
      data = { claimToken: "a".repeat(43), offer: { type: "offer", sdp } };
    }
    if (url.pathname.endsWith("/pre-accept")) {
      actions.push("pre_accept"); expect(await microphone(page, "muted")).toBe(true);
      await page.evaluate(async sdp => { await (window as unknown as { remotePeer: RTCPeerConnection }).remotePeer.setRemoteDescription({ type: "answer", sdp }); }, req.postDataJSON().answer);
      status = "PRE_ACCEPTED"; data = { status };
    }
    if (url.pathname.endsWith("/accept")) {
      actions.push("accept"); expect(await microphone(page,"muted")).toBe(true);
      if (scenario === "unconfirmed") return error("Meta did not confirm the call action.",502);
      status = "CONNECTED"; connectedAt = new Date().toISOString(); data = { status };
    }
    if (url.pathname.endsWith("/end")) { actions.push("end"); status = "ENDED"; data = { ended: true }; }
    if (url.pathname.endsWith("/heartbeat")) data = { active: true };
    return route.fulfill({ headers, json: { success: true, data } });
  });
  await page.goto("/agent/home");
  await expect(page.getByRole("main").getByRole("heading", { name: "My Queue", exact: true })).toBeVisible();
  if (scenario === "disabled") return actions;
  await expect(page.getByRole("button", { name: "Answer", exact: true })).toBeVisible();
  // Actual audio-only WebRTC peers, fake local media; no provider/public STUN/network call.
  await page.evaluate(async () => {
    const context = new AudioContext(), source = context.createOscillator(), output = context.createMediaStreamDestination();
    source.connect(output); source.start(); const peer = new RTCPeerConnection({ iceServers: [] });
    output.stream.getTracks().forEach(track => peer.addTrack(track, output.stream));
    await peer.setLocalDescription(await peer.createOffer());
    await new Promise<void>(resolve => { if (peer.iceGatheringState === "complete") return resolve(); peer.onicegatheringstatechange = () => { if (peer.iceGatheringState === "complete") resolve(); }; });
    Object.assign(window, { remotePeer: peer, callingOffer: peer.localDescription!.sdp, remoteAudio: context });
  });
  return actions;
}
async function microphone(page: Page, mode: "live" | "muted" | "ended") {
  return page.evaluate(mode => (window as unknown as { micTracks: MediaStreamTrack[] }).micTracks.every(track => mode === "live" ? track.enabled && track.readyState === "live" : mode === "muted" ? !track.enabled : track.readyState === "ended"),mode);
}
async function unmuteContrast(page: Page) {
  const button = page.getByRole("button", { name: "Unmute", exact: true });
  await button.hover();
  return button.evaluate(element => {
    const luminance = (color: string) => {
      const [r, g, b] = color.match(/[\d.]+/g)!.slice(0, 3).map(value => {
        const channel = Number(value) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const style = getComputedStyle(element);
    const text = luminance(style.color), background = luminance(style.backgroundColor);
    return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05);
  });
}
test("flag-off hides calling and never requests microphone", async ({ page, baseURL }) => {
  await fixture(page,new URL(baseURL!).origin,"disabled");
  await expect(page.getByRole("button", { name: "Open WhatsApp calls" })).toHaveCount(0);
  expect(await page.evaluate(() => Boolean((window as unknown as { micTracks?: unknown }).micTracks))).toBe(false);
});
test("real audio peers confirm before unmute; mute and hangup control actual tracks", async ({ page, baseURL }) => {
  const actions = await fixture(page,new URL(baseURL!).origin);
  await page.getByRole("button", { name: "Answer", exact: true }).click();
  await expect(page.getByRole("region", { name: "WhatsApp calls", exact: true }).getByRole("status")).toContainText("Connected",{timeout:30000});
  expect(actions.slice(0,3)).toEqual(["claim","pre_accept","accept"]); expect(await microphone(page,"live")).toBe(true);
  await page.getByRole("button", { name: "Mute", exact: true }).click(); expect(await microphone(page,"muted")).toBe(true);
  const panel = page.getByRole("region",{name:"WhatsApp calls",exact:true});
  expect(await panel.evaluate(el=>getComputedStyle(el).position)).toBe("fixed");
  expect((await page.getByRole("button",{name:"Hang up",exact:true}).boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await expect(page.getByRole("region", { name: "WhatsApp calls", exact: true }).getByRole("status")).toContainText(/Connected · [1-9]\d*s/);
  await expect.poll(() => unmuteContrast(page)).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({ path: test.info().outputPath("nexa-calling-browser-connected-dark.png") });
  await page.evaluate(()=>{localStorage.setItem("nx-theme","light");window.dispatchEvent(new StorageEvent("storage",{key:"nx-theme",newValue:"light"}));});
  await expect(page.locator("[data-portal-appearance]")).toHaveAttribute("data-portal-appearance","light");
  await expect.poll(() => unmuteContrast(page)).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({animations:"disabled",path:test.info().outputPath("nexa-calling-browser-connected-light.png")});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({animations:"disabled",path:test.info().outputPath("nexa-calling-browser-connected-mobile.png")});
  await page.getByRole("button", { name: "Hang up", exact: true }).click();
  await expect.poll(() => actions.includes("end")).toBe(true); expect(await microphone(page,"ended")).toBe(true);
});
test("unconfirmed acceptance never unmutes or reports connected", async ({ page, baseURL }) => {
  const actions = await fixture(page,new URL(baseURL!).origin,"unconfirmed");
  await page.getByRole("button", { name: "Answer", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Meta did not confirm" })).toBeVisible({timeout:30000});
  expect(actions).toContain("end"); expect(await microphone(page,"ended")).toBe(true);
});
test("losing claim stops microphone and never pre-accepts", async ({ page, baseURL }) => {
  const actions = await fixture(page,new URL(baseURL!).origin,"conflict");
  await page.getByRole("button", { name: "Answer", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Another agent answered" })).toBeVisible();
  expect(actions).toEqual(["claim"]); expect(await microphone(page,"ended")).toBe(true);
});

test("same-account token rotation preserves audio, logout closes it immediately", async ({ page, baseURL }) => {
  const actions = await fixture(page,new URL(baseURL!).origin);
  await page.getByRole("button",{name:"Answer",exact:true}).click();
  await expect(page.getByRole("region", { name: "WhatsApp calls", exact: true }).getByRole("status")).toContainText("Connected",{timeout:30000});
  await page.evaluate(() => { localStorage.setItem("nx_access",`header.${btoa(JSON.stringify({userId:"agent",tenantId:"business",role:"AGENT",exp:Math.floor(Date.now()/1000)+7200}))}.rotated`); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); });
  await expect(page.getByRole("region", { name: "WhatsApp calls", exact: true }).getByRole("status")).toContainText("Connected"); expect(await microphone(page,"live")).toBe(true); expect(actions).not.toContain("end");
  await page.evaluate(() => { localStorage.removeItem("nx_access"); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); });
  expect(await microphone(page,"ended")).toBe(true); await expect(page.getByRole("button",{name:"Open WhatsApp calls"})).toHaveCount(0);
});
test("a delayed previous-account response cannot restore caller details", async ({ page,baseURL }) => {
  await fixture(page,new URL(baseURL!).origin);
  let pending!: () => void; const gate = new Promise<void>(resolve => { pending=resolve; }); let requested=false;
  await page.route("**/api/v1/whatsapp-calls",async route => { requested=true; await gate; await route.fulfill({json:{success:true,data:{numbers:[],calls:[{id:"stale",caller:"PRIVATE OLD CALLER",status:"RINGING",expiresAt:new Date(Date.now()+60000).toISOString()}]}}}); });
  await expect.poll(() => requested,{timeout:10000}).toBe(true);
  await page.evaluate(() => { localStorage.setItem("nx_access",`header.${btoa(JSON.stringify({userId:"different-user",tenantId:"different-tenant",role:"AGENT",exp:Math.floor(Date.now()/1000)+3600}))}.new`); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); });
  pending(); await expect(page.getByText("PRIVATE OLD CALLER")).toHaveCount(0); await expect(page.getByText("Local test caller",{exact:true})).toHaveCount(0);
});
test("401 during claim is never auto-replayed with refreshed credentials", async ({ page,baseURL }) => {
  const actions = await fixture(page,new URL(baseURL!).origin,"expired"); await page.getByRole("button",{name:"Answer",exact:true}).click();
  await expect(page.getByRole("alert").filter({hasText:"Call access expired"})).toBeVisible();
  expect(actions).toEqual(["claim"]); expect(await microphone(page,"ended")).toBe(true);
});

test("a microphone permission delay spanning a poll does not cancel a ringing call", async ({page,baseURL}) => {
  await fixture(page,new URL(baseURL!).origin,"mic-delay"); await page.getByRole("button",{name:"Answer",exact:true}).click();
  await expect(page.getByRole("region", { name: "WhatsApp calls", exact: true }).getByRole("status")).toContainText("Waiting for microphone");
  await page.waitForTimeout(3300);
  await page.evaluate(()=>(window as unknown as {releaseMicrophone:()=>void}).releaseMicrophone());
  await expect(page.getByRole("region", { name: "WhatsApp calls", exact: true }).getByRole("status")).toContainText("Connected",{timeout:30000});
});
test("successful scope refresh removing this call closes microphone immediately",async({page,baseURL})=>{
  await fixture(page,new URL(baseURL!).origin);await page.getByRole("button",{name:"Answer",exact:true}).click();await expect(page.getByRole("region", { name: "WhatsApp calls", exact: true }).getByRole("status")).toContainText("Connected",{timeout:30000});
  await page.route("**/api/v1/whatsapp-calls",route=>route.fulfill({json:{success:true,data:{calls:[],numbers:[]}}}));
  await expect.poll(()=>microphone(page,"ended"),{timeout:6000}).toBe(true);
});

test("ongoing call outside bounded history is rechecked directly; lost scope stops it",async({page,baseURL})=>{
  await fixture(page,new URL(baseURL!).origin);await page.getByRole("button",{name:"Answer",exact:true}).click();await expect(page.getByRole("region", { name: "WhatsApp calls", exact: true }).getByRole("status")).toContainText("Connected",{timeout:30000});
  const current={id:"c1",numberId:"n1",caller:"Local test caller",status:"CONNECTED",claimedByMe:true,createdAt:new Date().toISOString(),connectedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),endedAt:null,durationSeconds:null};
  let reads=0;
  await page.route("**/api/v1/whatsapp-calls/c1",route=>{reads++;return route.fulfill({json:{success:true,data:current}});});
  await page.route("**/api/v1/whatsapp-calls",route=>route.fulfill({json:{success:true,data:{numbers:[{id:"n1",label:"Sales"}],calls:Array.from({length:56},(_,i)=>({...current,id:`history-${i}`,status:i<6?"CONNECTED":"ENDED",claimedByMe:i<6}))}}}));
  await expect.poll(()=>reads,{timeout:6000}).toBeGreaterThan(0);expect(await microphone(page,"live")).toBe(true);
  await page.route("**/api/v1/whatsapp-calls/c1",route=>route.fulfill({status:403,json:{success:false,error:{code:"FORBIDDEN",message:"Scope revoked"}}}));
  await expect.poll(()=>microphone(page,"ended"),{timeout:6000}).toBe(true);
});
