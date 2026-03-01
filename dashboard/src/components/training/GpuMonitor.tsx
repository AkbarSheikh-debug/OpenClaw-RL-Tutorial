"use client";

import { Cpu } from "lucide-react";
import Card from "@/components/shared/Card";
import { useDashboardStore } from "@/stores/dashboard-store";

function utilizationColor(pct: number) {
  if (pct >= 80) return "#00d46a";
  if (pct >= 50) return "#00c8e6";
  if (pct >= 30) return "#faad14";
  return "#ff4d4f";
}

export default function GpuMonitor() {
  const gpus = useDashboardStore((s) => s.gpus);

  if (!gpus.length) return null;

  return (
    <Card>
      <div className="flex items-center gap-2 mb-3">
        <Cpu className="h-4 w-4 text-secondary" />
        <span className="text-sm font-medium text-muted">GPU Utilization</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {gpus.map((gpu) => (
          <div
            key={gpu.index}
            className="rounded-lg border border-card-border bg-background p-3 text-center"
          >
            <div className="text-xs text-muted mb-1">GPU {gpu.index}</div>
            <div
              className="text-xl font-mono font-bold"
              style={{ color: utilizationColor(gpu.utilization) }}
            >
              {gpu.utilization}%
            </div>
            <div className="mt-1.5 h-1.5 rounded-full bg-card overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${gpu.utilization}%`,
                  backgroundColor: utilizationColor(gpu.utilization),
                }}
              />
            </div>
            <div className="text-[10px] text-muted mt-1">
              {gpu.memoryUsed}GB / {gpu.memoryTotal}GB &middot; {gpu.temperature}&deg;C
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
