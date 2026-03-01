"use client";

interface BadgeProps {
  children: React.ReactNode;
  variant?: "green" | "cyan" | "muted" | "danger" | "warning";
  className?: string;
}

const variantStyles = {
  green: "bg-primary/15 text-primary border-primary/30",
  cyan: "bg-secondary/15 text-secondary border-secondary/30",
  muted: "bg-muted/15 text-muted border-muted/30",
  danger: "bg-danger/15 text-danger border-danger/30",
  warning: "bg-warning/15 text-warning border-warning/30",
};

export default function Badge({ children, variant = "green", className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium font-mono ${variantStyles[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
