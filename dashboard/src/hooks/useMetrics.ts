"use client";

import { useEffect, useRef } from "react";
import { useDashboardStore } from "@/stores/dashboard-store";
import { POLL_INTERVALS } from "@/lib/constants";

export function useMetrics() {
  const { demoMode, setMetrics, setConnection, advanceDemoSample } = useDashboardStore();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    if (demoMode) {
      // In demo mode, advance the sample count every 4 seconds
      intervalRef.current = setInterval(() => {
        advanceDemoSample();
      }, 4000);
      return () => {
        if (intervalRef.current) clearInterval(intervalRef.current);
      };
    }

    async function fetchMetrics() {
      try {
        const res = await fetch("/api/metrics");
        if (res.ok) {
          const data = await res.json();
          setMetrics(data);
          setConnection({ metrics: true, sglang: true });
        } else {
          setConnection({ metrics: false });
        }
      } catch {
        setConnection({ metrics: false });
      }
    }

    fetchMetrics();
    intervalRef.current = setInterval(fetchMetrics, POLL_INTERVALS.metrics);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [demoMode, setMetrics, setConnection, advanceDemoSample]);
}
