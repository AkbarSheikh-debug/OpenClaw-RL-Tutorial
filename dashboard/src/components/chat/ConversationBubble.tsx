"use client";

import { motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import Badge from "@/components/shared/Badge";
import type { Conversation } from "@/lib/types";

function cleanResponse(text: string) {
  let cleaned = text;
  if (cleaned.includes("</think>")) {
    cleaned = cleaned.split("</think>").pop()?.trim() || cleaned;
  } else {
    cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>\s*/g, "").trim();
  }
  return cleaned.replace(/<\|im_end\|>/g, "").replace(/<\|im_start\|>/g, "").trim();
}

function scoreBadgeVariant(score: number) {
  if (score >= 0.8) return "green" as const;
  if (score >= 0.5) return "cyan" as const;
  return "danger" as const;
}

function scoreCircles(score: number) {
  const filled = Math.round(score * 3);
  return (
    <span className="inline-flex gap-0.5 ml-1">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={`inline-block h-1.5 w-1.5 rounded-full ${
            i < filled ? "bg-current" : "bg-muted/30"
          }`}
        />
      ))}
    </span>
  );
}

function formatTime(timestamp: string) {
  try {
    const d = new Date(timestamp);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

interface ConversationBubbleProps {
  conversation: Conversation;
  index: number;
}

export default function ConversationBubble({ conversation, index }: ConversationBubbleProps) {
  const isWhatsApp = conversation.source === "whatsapp";
  const time = formatTime(conversation.timestamp);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: index * 0.03 }}
      className="space-y-2"
    >
      {/* User message — right aligned */}
      <div className="flex justify-end">
        <div className="max-w-[85%] relative">
          <div className="rounded-2xl rounded-tr-sm px-3.5 py-2 bg-primary/15 border border-primary/25">
            <p className="text-sm text-foreground leading-relaxed">
              {conversation.user_message}
            </p>
            <div className="flex items-center justify-end gap-2 mt-1">
              {isWhatsApp && (
                <span className="text-[10px] text-primary/60 font-medium tracking-wide uppercase">
                  WhatsApp
                </span>
              )}
              <span className="text-[10px] text-muted/60">{time}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Assistant response — left aligned */}
      <div className="flex justify-start">
        <div className="max-w-[85%] relative">
          <div className="rounded-2xl rounded-tl-sm px-3.5 py-2 bg-card border border-card-border">
            <div className="chat-markdown text-sm text-foreground/90 leading-relaxed">
              <ReactMarkdown>{cleanResponse(conversation.assistant_response)}</ReactMarkdown>
            </div>
            <div className="flex items-center justify-between gap-3 mt-1.5 pt-1 border-t border-card-border/50">
              {conversation.score !== null ? (
                <Badge variant={scoreBadgeVariant(conversation.score)}>
                  PRM: {conversation.score.toFixed(2)}
                  {scoreCircles(conversation.score)}
                </Badge>
              ) : (
                <Badge variant="muted">Scoring...</Badge>
              )}
              <span className="text-[10px] text-muted/60">{time}</span>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
