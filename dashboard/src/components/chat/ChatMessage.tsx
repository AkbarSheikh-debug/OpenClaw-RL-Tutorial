"use client";

import { motion } from "framer-motion";
import { User, Bot } from "lucide-react";
import ReactMarkdown from "react-markdown";
import Badge from "@/components/shared/Badge";
import type { ChatMessage as ChatMessageType } from "@/lib/types";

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

interface ChatMessageProps {
  message: ChatMessageType;
}

export default function ChatMessage({ message }: ChatMessageProps) {
  const isUser = message.role === "user";

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className={`flex gap-3 ${isUser ? "flex-row-reverse" : ""}`}
    >
      <div
        className={`flex-shrink-0 h-7 w-7 rounded-full flex items-center justify-center ${
          isUser ? "bg-secondary/20" : "bg-primary/20"
        }`}
      >
        {isUser ? (
          <User className="h-3.5 w-3.5 text-secondary" />
        ) : (
          <Bot className="h-3.5 w-3.5 text-primary" />
        )}
      </div>
      <div
        className={`flex-1 min-w-0 ${isUser ? "text-right" : ""}`}
      >
        <div
          className={`inline-block rounded-xl px-4 py-2.5 text-sm max-w-[90%] text-left ${
            isUser
              ? "bg-secondary/10 border border-secondary/20 text-foreground"
              : "bg-card border border-card-border text-foreground"
          }`}
        >
          {isUser ? (
            <p>{message.content}</p>
          ) : (
            <div className="chat-markdown">
              <ReactMarkdown>{message.content}</ReactMarkdown>
            </div>
          )}
        </div>
        {message.score !== undefined && (
          <div className="mt-1">
            <Badge variant={scoreBadgeVariant(message.score)}>
              Score: {message.score.toFixed(2)}
              {scoreCircles(message.score)}
            </Badge>
          </div>
        )}
      </div>
    </motion.div>
  );
}
