/** Keeps asynchronous screen reads/actions within the same account and focus visit. */
export function createChannelRequestGuard(readIdentity: () => string | null) {
  let focused = false;
  let visit = 0;
  let request = 0;
  function capture() {
    const owner = readIdentity();
    const startedVisit = visit;
    return () => focused && owner !== null && startedVisit === visit && owner === readIdentity();
  }
  return {
    focus() { focused = true; visit += 1; request += 1; },
    blur() { focused = false; visit += 1; request += 1; },
    capture,
    start() {
      const current = capture();
      const startedRequest = ++request;
      return () => startedRequest === request && current();
    },
  };
}
