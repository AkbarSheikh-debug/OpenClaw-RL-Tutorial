"use client";

import { useMemo } from "react";
import { Line } from "react-chartjs-2";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Filler,
} from "chart.js";
import { TrendingUp } from "lucide-react";
import Card from "@/components/shared/Card";
import { useDashboardStore } from "@/stores/dashboard-store";
import { COLORS, CHART_OPTIONS } from "@/lib/constants";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Filler);

export default function ScoreChart() {
  const metrics = useDashboardStore((s) => s.metrics);

  const chartData = useMemo(() => {
    if (!metrics?.chartScores?.length) return null;

    const labels = metrics.chartScores.map((s) => `#${s.index}`);
    const scores = metrics.chartScores.map((s) => s.score);

    return {
      labels,
      datasets: [
        {
          label: "PRM Score",
          data: scores,
          borderColor: COLORS.primary,
          backgroundColor: `${COLORS.primary}20`,
          fill: true,
          pointBackgroundColor: scores.map((s) =>
            s >= 0.8 ? COLORS.primary : s >= 0.5 ? COLORS.secondary : COLORS.danger
          ),
          pointBorderColor: "transparent",
        },
      ],
    };
  }, [metrics]);

  if (!chartData) return null;

  return (
    <Card>
      <div className="flex items-center gap-2 mb-3">
        <TrendingUp className="h-4 w-4 text-primary" />
        <span className="text-sm font-medium text-muted">PRM Score Trend</span>
      </div>
      <div className="h-48">
        <Line data={chartData} options={CHART_OPTIONS as Parameters<typeof Line>[0]["options"]} />
      </div>
    </Card>
  );
}
