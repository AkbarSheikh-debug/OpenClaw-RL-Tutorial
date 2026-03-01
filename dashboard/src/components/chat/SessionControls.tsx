"use client";

import { RotateCcw, Hash } from "lucide-react";
import GlowButton from "@/components/shared/GlowButton";

interface SessionControlsProps {
  sessionId: string;
  onNewSession: () => void;
}

export default function SessionControls({ sessionId, onNewSession }: SessionControlsProps) {
  return (
    <div className="flex items-center justify-between border-t border-card-border px-4 py-2">
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <Hash className="h-3 w-3" />
        <span className="font-mono">{sessionId}</span>
      </div>
      <GlowButton variant="ghost" onClick={onNewSession}>
        <RotateCcw className="h-3.5 w-3.5" />
        New Session
      </GlowButton>
    </div>
  );
}
