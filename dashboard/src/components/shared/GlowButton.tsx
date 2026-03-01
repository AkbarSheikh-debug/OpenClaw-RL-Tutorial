"use client";

import { motion } from "framer-motion";

interface GlowButtonProps {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: "green" | "cyan" | "ghost";
  disabled?: boolean;
  className?: string;
  type?: "button" | "submit";
}

export default function GlowButton({
  children,
  onClick,
  variant = "green",
  disabled = false,
  className = "",
  type = "button",
}: GlowButtonProps) {
  const base = "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-all disabled:opacity-40 disabled:cursor-not-allowed";

  const variants = {
    green: "bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25 hover:shadow-[0_0_15px_rgba(0,212,106,0.3)]",
    cyan: "bg-secondary/15 text-secondary border border-secondary/30 hover:bg-secondary/25 hover:shadow-[0_0_15px_rgba(0,200,230,0.3)]",
    ghost: "text-muted border border-card-border hover:text-foreground hover:border-foreground/30",
  };

  return (
    <motion.button
      type={type}
      whileTap={disabled ? undefined : { scale: 0.97 }}
      onClick={onClick}
      disabled={disabled}
      className={`${base} ${variants[variant]} ${className}`}
    >
      {children}
    </motion.button>
  );
}
