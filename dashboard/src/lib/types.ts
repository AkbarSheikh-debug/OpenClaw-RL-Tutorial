export interface ScoreEntry {
  index: number;
  score: number;
  promptPreview: string;
  timestamp: string;
}

export interface MetricsData {
  totalSamples: number;
  batchProgress: number;
  batchSize: number;
  trainingSteps: number;
  averageScore: number;
  recentScores: ScoreEntry[];
  chartScores: { index: number; score: number }[];
}

export interface GpuInfo {
  index: number;
  name: string;
  utilization: number;
  memoryUsed: number;
  memoryTotal: number;
  temperature: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  score?: number;
  timestamp: Date;
}

export interface Conversation {
  session_id: string;
  turn: number;
  timestamp: string;
  user_message: string;
  assistant_response: string;
  score: number | null;
  source: "whatsapp" | "dashboard";
}

export interface ConnectionStatus {
  sglang: boolean;
  metrics: boolean;
}
