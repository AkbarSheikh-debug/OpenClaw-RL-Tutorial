"use client";

import { useState } from "react";
import { MessageSquare } from "lucide-react";
import { useDashboardStore } from "@/stores/dashboard-store";
import { useChat } from "@/hooks/useChat";
import ConversationFeed from "./ConversationFeed";
import MessageList from "./MessageList";
import ChatInput from "./ChatInput";
import SessionControls from "./SessionControls";

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

function LiveDot() {
  return (
    <span className="relative flex h-2 w-2">
      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
      <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
    </span>
  );
}

type Tab = "chat" | "live";

export default function ChatPanel() {
  const [tab, setTab] = useState<Tab>("chat");
  const conversations = useDashboardStore((s) => s.conversations);
  const demoMode = useDashboardStore((s) => s.demoMode);
  const { messages, sessionId, chatLoading, sendMessage, newSession } = useChat();

  return (
    <div className="flex flex-col h-full">
      {/* Tab Header */}
      <div className="flex items-center border-b border-card-border">
        <button
          onClick={() => setTab("chat")}
          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-colors ${
            tab === "chat"
              ? "text-primary border-b-2 border-primary"
              : "text-muted hover:text-foreground"
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          Chat
        </button>
        <button
          onClick={() => setTab("live")}
          className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-colors ${
            tab === "live"
              ? "text-primary border-b-2 border-primary"
              : "text-muted hover:text-foreground"
          }`}
        >
          <WhatsAppIcon className="h-4 w-4" />
          Live Feed
          <LiveDot />
          <span className="text-[11px] font-mono text-muted/60">
            {conversations.length}
          </span>
        </button>
      </div>

      {/* Tab Content */}
      {tab === "chat" ? (
        <>
          <MessageList messages={messages} loading={chatLoading} />
          <SessionControls sessionId={sessionId} onNewSession={newSession} />
          <ChatInput onSend={sendMessage} disabled={chatLoading} />
        </>
      ) : (
        <>
          <ConversationFeed conversations={conversations} />
          <div className="border-t border-card-border bg-card/60 backdrop-blur-sm px-4 py-2">
            <div className="flex items-center justify-between text-[11px] text-muted/60">
              <span className="flex items-center gap-1.5">
                <WhatsAppIcon className="h-3 w-3" />
                {demoMode ? "Demo mode" : "Connected to OpenClaw pipeline"}
              </span>
              <span className="font-mono">
                {conversations.length > 0
                  ? `Latest: ${new Date(conversations[conversations.length - 1].timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                  : "No messages yet"}
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
