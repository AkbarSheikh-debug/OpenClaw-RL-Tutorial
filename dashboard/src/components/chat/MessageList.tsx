"use client";

import { useEffect, useRef } from "react";
import { AnimatePresence } from "framer-motion";
import ChatMessage from "./ChatMessage";
import type { ChatMessage as ChatMessageType } from "@/lib/types";

interface MessageListProps {
  messages: ChatMessageType[];
  loading?: boolean;
}

export default function MessageList({ messages, loading }: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, loading]);

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4">
      {messages.length === 0 && (
        <div className="flex items-center justify-center h-full text-muted text-sm">
          Send a message to start chatting with the model
        </div>
      )}
      <AnimatePresence initial={false}>
        {messages.map((msg) => (
          <ChatMessage key={msg.id} message={msg} />
        ))}
      </AnimatePresence>
      {loading && (
        <div className="flex gap-3">
          <div className="flex-shrink-0 h-7 w-7 rounded-full flex items-center justify-center bg-primary/20">
            <div className="h-3.5 w-3.5 rounded-full bg-primary/50 animate-pulse" />
          </div>
          <div className="bg-card border border-card-border rounded-xl px-4 py-3">
            <div className="flex gap-1">
              <span className="h-2 w-2 rounded-full bg-muted animate-bounce" style={{ animationDelay: "0ms" }} />
              <span className="h-2 w-2 rounded-full bg-muted animate-bounce" style={{ animationDelay: "150ms" }} />
              <span className="h-2 w-2 rounded-full bg-muted animate-bounce" style={{ animationDelay: "300ms" }} />
            </div>
          </div>
        </div>
      )}
      <div ref={bottomRef} />
    </div>
  );
}
