export const COLORS = {
  primary: "#00d46a",
  primaryDim: "rgba(0, 212, 106, 0.2)",
  secondary: "#00c8e6",
  secondaryDim: "rgba(0, 200, 230, 0.2)",
  background: "#0a0a0a",
  card: "#121212",
  border: "#1e1e1e",
  muted: "#888888",
  danger: "#ff4d4f",
  warning: "#faad14",
} as const;

export const CHART_OPTIONS = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: "#1a1a1a",
      borderColor: "#333",
      borderWidth: 1,
      titleColor: "#fff",
      bodyColor: "#ccc",
      padding: 10,
      cornerRadius: 8,
    },
  },
  scales: {
    x: {
      grid: { color: "#1e1e1e" },
      ticks: { color: "#666", maxTicksLimit: 10 },
    },
    y: {
      min: 0,
      max: 1,
      grid: { color: "#1e1e1e" },
      ticks: { color: "#666", stepSize: 0.25 },
    },
  },
  elements: {
    point: { radius: 3, hoverRadius: 5 },
    line: { tension: 0.3, borderWidth: 2 },
  },
} as const;

export const POLL_INTERVALS = {
  metrics: 3000,
  gpu: 5000,
} as const;

export const BATCH_SIZE = 32;
