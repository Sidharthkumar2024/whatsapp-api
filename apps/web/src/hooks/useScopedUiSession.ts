"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../lib/api";

/** A keyed workspace must not complete callbacks after removal or account change. */
export function useScopedUiSession() {
  const [session] = useState(captureBrowserSession);
  const [invalidated, setInvalidated] = useState(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const isCurrent = useCallback(() => mounted.current && browserSessionIsCurrent(session), [session]);
  useEffect(() => {
    const changed = () => {
      if (!browserSessionIsCurrent(session)) { mounted.current = false; setInvalidated(true); }
    };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, changed); window.addEventListener("storage", changed);
    changed();
    return () => { window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, changed); window.removeEventListener("storage", changed); };
  }, [session]);
  return { session, isCurrent, invalidated };
}
