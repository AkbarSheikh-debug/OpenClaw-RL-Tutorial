"use client";

import { useEffect, useRef } from "react";
import { useDashboardStore } from "@/stores/dashboard-store";

const POLL_INTERVAL = 5000;

export function useConversations() {
  const { demoMode, setConversations } = useDashboardStore();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    if (demoMode) return;

    async function fetchConversations() {
      try {
        const res = await fetch("/api/conversations");
        if (res.ok) {
          const data = await res.json();
          if (data.conversations) {
            setConversations(data.conversations);
          }
        }
      } catch {
        // silently ignore
      }
    }

    fetchConversations();
    intervalRef.current = setInterval(fetchConversations, POLL_INTERVAL);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [demoMode, setConversations]);
}
