"use client";

import { motion } from "framer-motion";

interface CardProps {
  children: React.ReactNode;
  className?: string;
  glow?: "green" | "cyan" | "none";
  hover?: boolean;
}

export default function Card({ children, className = "", glow = "none", hover = false }: CardProps) {
  const glowClass = glow === "green" ? "glow-green" : glow === "cyan" ? "glow-cyan" : "";

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      whileHover={hover ? { y: -2, transition: { duration: 0.2 } } : undefined}
      className={`rounded-xl border border-card-border bg-card p-4 ${glowClass} ${className}`}
    >
      {children}
    </motion.div>
  );
}
