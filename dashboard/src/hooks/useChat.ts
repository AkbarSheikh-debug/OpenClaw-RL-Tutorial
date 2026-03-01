"use client";

import { useCallback } from "react";
import { useDashboardStore } from "@/stores/dashboard-store";
import type { ChatMessage } from "@/lib/types";

export function useChat() {
  const {
    messages,
    sessionId,
    chatLoading,
    addMessage,
    setChatLoading,
    newSession,
    demoMode,
  } = useDashboardStore();

  const sendMessage = useCallback(
    async (content: string) => {
      const userMsg: ChatMessage = {
        id: Math.random().toString(36).slice(2, 10),
        role: "user",
        content,
        timestamp: new Date(),
      };
      addMessage(userMsg);
      setChatLoading(true);

      if (demoMode) {
        // Simulate a response in demo mode
        setTimeout(() => {
          const demoResponse: ChatMessage = {
            id: Math.random().toString(36).slice(2, 10),
            role: "assistant",
            content:
              "This is a demo response. Connect to your RunPod instance to chat with the live model.\n\n```python\nprint('Hello from OpenClaw-RL!')\n```",
            score: Math.round(Math.random() * 100) / 100,
            timestamp: new Date(),
          };
          addMessage(demoResponse);
          setChatLoading(false);
        }, 1500);
        return;
      }

      try {
        // Build messages array for the API
        const apiMessages = [
          ...messages
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({ role: m.role, content: m.content })),
          { role: "user" as const, content },
        ];

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: apiMessages, sessionId }),
        });

        if (!res.ok) {
          const err = await res.json();
          throw new Error(err.error || "Chat request failed");
        }

        const data = await res.json();

        const assistantMsg: ChatMessage = {
          id: Math.random().toString(36).slice(2, 10),
          role: "assistant",
          content: data.content,
          timestamp: new Date(),
        };
        addMessage(assistantMsg);
      } catch (error) {
        const errorMsg: ChatMessage = {
          id: Math.random().toString(36).slice(2, 10),
          role: "assistant",
          content: `Error: ${error instanceof Error ? error.message : "Failed to get response"}`,
          timestamp: new Date(),
        };
        addMessage(errorMsg);
      } finally {
        setChatLoading(false);
      }
    },
    [messages, sessionId, demoMode, addMessage, setChatLoading]
  );

  return { messages, sessionId, chatLoading, sendMessage, newSession };
}
