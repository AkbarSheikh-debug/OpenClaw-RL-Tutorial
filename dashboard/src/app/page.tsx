"use client";

import { useEffect } from "react";
import Header from "@/components/layout/Header";
import DashboardShell from "@/components/layout/DashboardShell";
import TrainingPanel from "@/components/training/TrainingPanel";
import ChatPanel from "@/components/chat/ChatPanel";
import { useDashboardStore } from "@/stores/dashboard-store";
import { useMetrics } from "@/hooks/useMetrics";
import { useGpu } from "@/hooks/useGpu";
import { useConversations } from "@/hooks/useConversations";

export default function Home() {
  const initDemo = useDashboardStore((s) => s.initDemo);

  // Initialize demo mode on first load
  useEffect(() => {
    initDemo();
  }, [initDemo]);

  // Start polling
  useMetrics();
  useGpu();
  useConversations();

  return (
    <div className="h-screen flex flex-col bg-background">
      <Header />
      <DashboardShell
        left={<TrainingPanel />}
        right={<ChatPanel />}
      />
    </div>
  );
}
