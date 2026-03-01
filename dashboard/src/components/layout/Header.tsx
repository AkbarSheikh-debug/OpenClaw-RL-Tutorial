"use client";

import { Zap, Wifi, WifiOff, ToggleLeft, ToggleRight } from "lucide-react";
import Badge from "@/components/shared/Badge";
import AnimatedCounter from "@/components/shared/AnimatedCounter";
import { useDashboardStore } from "@/stores/dashboard-store";

export default function Header() {
  const { metrics, connection, demoMode, setDemoMode, initDemo } = useDashboardStore();

  const isConnected = connection.metrics;

  return (
    <header className="flex items-center justify-between border-b border-card-border bg-card/80 backdrop-blur-sm px-6 py-3">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <Zap className="h-5 w-5 text-primary" />
          <h1 className="text-lg font-semibold">
            <span className="text-gradient">OpenClaw-RL</span>
            <span className="text-muted ml-2 text-sm font-normal">Live Training</span>
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-4">
        {metrics && (
          <>
            <Badge variant="cyan">
              Samples: <AnimatedCounter value={metrics.totalSamples} className="font-bold" />/
              {metrics.batchSize}
            </Badge>
            <Badge variant="green">
              Avg: <AnimatedCounter value={metrics.averageScore} decimals={2} className="font-bold" />
            </Badge>
            <Badge variant="muted">
              Steps: <AnimatedCounter value={metrics.trainingSteps} />
            </Badge>
          </>
        )}

        <button
          onClick={() => {
            if (!demoMode) {
              initDemo();
            } else {
              setDemoMode(false);
            }
          }}
          className="flex items-center gap-1.5 text-xs text-muted hover:text-foreground transition-colors"
          title={demoMode ? "Switch to live mode" : "Switch to demo mode"}
        >
          {demoMode ? (
            <ToggleRight className="h-4 w-4 text-primary" />
          ) : (
            <ToggleLeft className="h-4 w-4" />
          )}
          {demoMode ? "Demo" : "Live"}
        </button>

        <div className="flex items-center gap-1.5">
          {isConnected ? (
            <Wifi className="h-4 w-4 text-primary" />
          ) : (
            <WifiOff className="h-4 w-4 text-muted" />
          )}
          <span
            className={`h-2 w-2 rounded-full ${
              isConnected ? "bg-primary animate-pulse-dot" : "bg-muted"
            }`}
          />
          <span className="text-xs text-muted">
            {demoMode ? "Demo" : isConnected ? "Connected" : "Disconnected"}
          </span>
        </div>
      </div>
    </header>
  );
}
