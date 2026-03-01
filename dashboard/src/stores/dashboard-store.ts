import { create } from "zustand";
import type { MetricsData, GpuInfo, ChatMessage, ConnectionStatus, Conversation } from "@/lib/types";
import { generateDemoMetrics, generateDemoGpus, generateDemoChatMessages, generateDemoConversations } from "@/lib/demo-data";

interface DashboardState {
  // Mode
  demoMode: boolean;
  setDemoMode: (demo: boolean) => void;

  // Connection
  connection: ConnectionStatus;
  setConnection: (status: Partial<ConnectionStatus>) => void;

  // Metrics
  metrics: MetricsData | null;
  setMetrics: (data: MetricsData) => void;

  // GPU
  gpus: GpuInfo[];
  setGpus: (data: GpuInfo[]) => void;

  // Chat
  messages: ChatMessage[];
  sessionId: string;
  chatLoading: boolean;
  addMessage: (msg: ChatMessage) => void;
  updateLastAssistantScore: (score: number) => void;
  setChatLoading: (loading: boolean) => void;
  newSession: () => void;
  clearMessages: () => void;

  // Conversations (live feed from pipeline)
  conversations: Conversation[];
  setConversations: (data: Conversation[]) => void;

  // Demo
  initDemo: () => void;
  demoSampleCount: number;
  advanceDemoSample: () => void;
}

function generateId() {
  return Math.random().toString(36).slice(2, 10);
}

export const useDashboardStore = create<DashboardState>((set, get) => ({
  demoMode: true,
  setDemoMode: (demo) =>
    set(demo
      ? { demoMode: true }
      : {
          demoMode: false,
          metrics: { totalSamples: 0, batchProgress: 0, batchSize: 32, trainingSteps: 0, averageScore: 0, recentScores: [], chartScores: [] },
          gpus: [],
          conversations: [],
          messages: [],
          connection: { sglang: false, metrics: false },
        }
    ),

  connection: { sglang: false, metrics: false },
  setConnection: (status) =>
    set((s) => ({ connection: { ...s.connection, ...status } })),

  metrics: null,
  setMetrics: (data) => set({ metrics: data }),

  gpus: [],
  setGpus: (data) => set({ gpus: data }),

  messages: [],
  sessionId: generateId(),
  chatLoading: false,
  addMessage: (msg) => set((s) => ({ messages: [...s.messages, msg] })),
  updateLastAssistantScore: (score) =>
    set((s) => {
      const msgs = [...s.messages];
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].role === "assistant") {
          msgs[i] = { ...msgs[i], score };
          break;
        }
      }
      return { messages: msgs };
    }),
  setChatLoading: (loading) => set({ chatLoading: loading }),
  newSession: () =>
    set({ messages: [], sessionId: generateId(), chatLoading: false }),
  clearMessages: () => set({ messages: [] }),

  conversations: [],
  setConversations: (data) => set({ conversations: data }),

  demoSampleCount: 18,
  initDemo: () => {
    const count = 18;
    set({
      demoMode: true,
      demoSampleCount: count,
      metrics: generateDemoMetrics(count),
      gpus: generateDemoGpus(),
      messages: generateDemoChatMessages(),
      conversations: generateDemoConversations(),
      connection: { sglang: true, metrics: true },
    });
  },
  advanceDemoSample: () => {
    const count = Math.min(get().demoSampleCount + 1, 64);
    set({
      demoSampleCount: count,
      metrics: generateDemoMetrics(count),
    });
  },
}));
