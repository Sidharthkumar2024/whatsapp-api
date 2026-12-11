import { createChannelRequestGuard } from "./channelRequestGuard";

it("rejects older snapshots and all requests from a previous focus visit", () => {
  const guard = createChannelRequestGuard(() => "tenant:user:session1");
  expect(guard.start()()).toBe(false);
  guard.focus();
  const initial = guard.start();
  const latest = guard.start();
  expect(initial()).toBe(false);
  expect(latest()).toBe(true);
  guard.blur();
  expect(latest()).toBe(false);
  guard.focus();
  expect(latest()).toBe(false);
  expect(guard.start()()).toBe(true);
});

it("blocks old account and same-account reauthentication results and actions", () => {
  let identity: string | null = "tenant:user:session1";
  const guard = createChannelRequestGuard(() => identity);
  guard.focus();
  const read = guard.start();
  const action = guard.capture();
  identity = "other-tenant:other-user:session2";
  expect(read()).toBe(false);
  expect(action()).toBe(false);
  identity = "tenant:user:session3";
  expect(action()).toBe(false);
  identity = null;
  expect(guard.capture()()).toBe(false);
});

it("retains same-visit actions across harmless refreshes but stops them after blur", () => {
  const guard = createChannelRequestGuard(() => "tenant:user:session1");
  guard.focus();
  const action = guard.capture();
  guard.start(); guard.start();
  expect(action()).toBe(true);
  guard.blur();
  expect(action()).toBe(false);
});
