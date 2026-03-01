"use client";

import { useEffect, useRef } from "react";
import { useDashboardStore } from "@/stores/dashboard-store";
import { POLL_INTERVALS } from "@/lib/constants";

export function useGpu() {
  const { demoMode, setGpus } = useDashboardStore();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    if (demoMode) return;

    async function fetchGpu() {
      try {
        const res = await fetch("/api/gpu");
        if (res.ok) {
          const data = await res.json();
          setGpus(data.gpus || data);
        }
      } catch {
        // GPU fetch failed silently
      }
    }

    fetchGpu();
    intervalRef.current = setInterval(fetchGpu, POLL_INTERVALS.gpu);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [demoMode, setGpus]);
}
