"use client";

import { useEffect, useRef } from "react";
import { AnimatePresence } from "framer-motion";
import ConversationBubble from "./ConversationBubble";
import type { Conversation } from "@/lib/types";

interface ConversationFeedProps {
  conversations: Conversation[];
}

function formatDateDivider(timestamp: string) {
  try {
    const d = new Date(timestamp);
    const now = new Date();
    const diff = now.getTime() - d.getTime();
    const days = Math.floor(diff / 86400000);

    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function shouldShowDivider(conversations: Conversation[], index: number) {
  if (index === 0) return true;
  const prev = new Date(conversations[index - 1].timestamp).toDateString();
  const curr = new Date(conversations[index].timestamp).toDateString();
  return prev !== curr;
}

export default function ConversationFeed({ conversations }: ConversationFeedProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conversations.length]);

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-3 whatsapp-bg">
      {conversations.length === 0 && (
        <div className="flex items-center justify-center h-full text-muted text-sm">
          <div className="text-center space-y-2">
            <div className="text-3xl opacity-40">
              <svg className="h-12 w-12 mx-auto" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
            </div>
            <p>Waiting for conversations...</p>
            <p className="text-xs text-muted/60">Messages from WhatsApp and the pipeline will appear here</p>
          </div>
        </div>
      )}

      <AnimatePresence initial={false}>
        {conversations.map((convo, i) => (
          <div key={`${convo.session_id}-${convo.turn}`}>
            {shouldShowDivider(conversations, i) && (
              <div className="flex items-center justify-center my-3">
                <span className="px-3 py-1 rounded-lg bg-card/80 border border-card-border text-[11px] text-muted font-medium">
                  {formatDateDivider(convo.timestamp)}
                </span>
              </div>
            )}

            {/* Show session divider when session changes */}
            {i > 0 && conversations[i - 1].session_id !== convo.session_id && (
              <div className="flex items-center gap-3 my-3">
                <div className="flex-1 h-px bg-card-border/50" />
                <span className="text-[10px] text-muted/50 font-mono">
                  {convo.source === "whatsapp" ? "wa" : "dash"}:{convo.session_id.slice(-6)}
                </span>
                <div className="flex-1 h-px bg-card-border/50" />
              </div>
            )}

            <ConversationBubble conversation={convo} index={i} />
          </div>
        ))}
      </AnimatePresence>

      <div ref={bottomRef} />
    </div>
  );
}
