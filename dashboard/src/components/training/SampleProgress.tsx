"use client";

import { motion } from "framer-motion";
import { Target, PartyPopper } from "lucide-react";
import Card from "@/components/shared/Card";
import AnimatedCounter from "@/components/shared/AnimatedCounter";
import { useDashboardStore } from "@/stores/dashboard-store";

export default function SampleProgress() {
  const metrics = useDashboardStore((s) => s.metrics);
  if (!metrics) return null;

  const { batchProgress, batchSize, trainingSteps } = metrics;
  const pct = (batchProgress / batchSize) * 100;
  const isComplete = batchProgress === batchSize;

  return (
    <Card glow={isComplete ? "green" : "none"}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          {isComplete ? (
            <PartyPopper className="h-4 w-4 text-primary" />
          ) : (
            <Target className="h-4 w-4 text-secondary" />
          )}
          <span className="text-sm font-medium text-muted">Batch Progress</span>
        </div>
        <span className="font-mono text-sm">
          <AnimatedCounter value={batchProgress} className="text-foreground font-bold" />
          <span className="text-muted">/{batchSize}</span>
        </span>
      </div>

      <div className="relative h-3 rounded-full bg-background overflow-hidden">
        <motion.div
          className="absolute inset-y-0 left-0 rounded-full"
          style={{
            background: isComplete
              ? "linear-gradient(90deg, #00d46a, #00c8e6)"
              : "linear-gradient(90deg, #00d46a, #00d46a99)",
          }}
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        />
        {isComplete && (
          <motion.div
            className="absolute inset-0 rounded-full"
            style={{ background: "linear-gradient(90deg, #00d46a33, #00c8e633)" }}
            animate={{ opacity: [0.3, 0.7, 0.3] }}
            transition={{ duration: 1.5, repeat: Infinity }}
          />
        )}
      </div>

      {isComplete && (
        <motion.p
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-xs text-primary mt-2 font-medium"
        >
          Training Step Triggered! (Step {trainingSteps})
        </motion.p>
      )}
    </Card>
  );
}
