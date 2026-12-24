"use client";

import { useEffect, useRef } from "react";
import { STALE_ACTION_EVENT } from "@/lib/stale-action";

export function useUpdateDraft<T>(id: string, value: T | null, restore: (value: T) => void, keepOnRefresh = false) {
  const current = useRef({ value, restore });
  useEffect(() => {
    current.current = { value, restore };
  }, [value, restore]);
  useEffect(() => {
    const key = `pd-update-draft:${window.location.pathname}:${id}`;
    try {
      const saved = sessionStorage.getItem(key);
      if (saved !== null) {
        sessionStorage.removeItem(key);
        current.current.restore(JSON.parse(saved) as T);
      }
    } catch {
      // Session storage can be blocked in this browser.
    }
    const keep = () => {
      try {
        if (current.current.value !== null) sessionStorage.setItem(key, JSON.stringify(current.current.value));
        else sessionStorage.removeItem(key);
      } catch {
        // Leave the usual unsaved-changes warning in place.
      }
    };
    window.addEventListener(STALE_ACTION_EVENT, keep);
    if (keepOnRefresh) window.addEventListener("pagehide", keep);
    return () => {
      window.removeEventListener(STALE_ACTION_EVENT, keep);
      if (keepOnRefresh) window.removeEventListener("pagehide", keep);
    };
  }, [id, keepOnRefresh]);
}
