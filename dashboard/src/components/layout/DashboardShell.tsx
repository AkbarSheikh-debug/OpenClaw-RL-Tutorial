"use client";

interface DashboardShellProps {
  left: React.ReactNode;
  right: React.ReactNode;
}

export default function DashboardShell({ left, right }: DashboardShellProps) {
  return (
    <div className="grid h-[calc(100vh-53px)] grid-cols-1 lg:grid-cols-[55fr_45fr] gap-0">
      <div className="overflow-y-auto border-r border-card-border p-4 bg-grid-dots">
        {left}
      </div>
      <div className="overflow-hidden flex flex-col">
        {right}
      </div>
    </div>
  );
}
