"use client";

import { motion, AnimatePresence } from "framer-motion";
import { List } from "lucide-react";
import Card from "@/components/shared/Card";
import Badge from "@/components/shared/Badge";
import { useDashboardStore } from "@/stores/dashboard-store";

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
            i < filled ? "bg-primary" : "bg-muted/30"
          }`}
        />
      ))}
    </span>
  );
}

export default function TrainingLog() {
  const metrics = useDashboardStore((s) => s.metrics);

  if (!metrics?.recentScores?.length) return null;

  const scores = [...metrics.recentScores].reverse();

  return (
    <Card>
      <div className="flex items-center gap-2 mb-3">
        <List className="h-4 w-4 text-secondary" />
        <span className="text-sm font-medium text-muted">Recent Scores</span>
      </div>
      <div className="space-y-1 max-h-48 overflow-y-auto">
        <AnimatePresence initial={false}>
          {scores.map((entry) => (
            <motion.div
              key={entry.index}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              className="flex items-center gap-2 py-1.5 px-2 rounded-lg hover:bg-background/50 transition-colors"
            >
              <span className="font-mono text-xs text-muted w-8">#{entry.index}</span>
              <Badge variant={scoreBadgeVariant(entry.score)}>
                {entry.score.toFixed(2)}
                {scoreCircles(entry.score)}
              </Badge>
              <span className="text-xs text-muted truncate flex-1">
                &ldquo;{entry.promptPreview}&hellip;&rdquo;
              </span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Card>
  );
}
