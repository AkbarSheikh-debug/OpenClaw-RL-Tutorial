import type { MetricsData, GpuInfo, ChatMessage, ScoreEntry, Conversation } from "./types";

const DEMO_PROMPTS = [
  "Explain quicksort in simple terms.",
  "Write a Python function for binary search.",
  "What is recursion? Explain with an example.",
  "Compare REST and GraphQL APIs.",
  "Explain Docker containers briefly.",
  "What are linked lists? When to use them?",
  "Write a haiku about machine learning.",
  "Explain the concept of Big O notation.",
  "What is reinforcement learning?",
  "Compare Python and Rust for systems programming.",
  "Explain how hash tables work.",
  "What is the CAP theorem?",
  "Write a Python palindrome checker.",
  "Explain attention mechanism in transformers.",
  "What are common Git mistakes?",
  "Explain TCP vs UDP.",
  "What is gradient descent?",
  "Explain microservices architecture.",
  "Write a Python function to reverse a linked list.",
  "What is the difference between threads and processes?",
  "Explain database indexing.",
  "What is memoization? Give an example.",
  "Explain the observer pattern.",
  "Write a Python context manager.",
];

function generateScoreTrend(count: number): number[] {
  const scores: number[] = [];
  for (let i = 0; i < count; i++) {
    // Trend upward: phase 1 (~0.45), phase 2 (~0.6), phase 3 (~0.75)
    let base: number;
    if (i < 10) base = 0.35 + Math.random() * 0.3;
    else if (i < 20) base = 0.5 + Math.random() * 0.3;
    else base = 0.6 + Math.random() * 0.35;
    scores.push(Math.min(1, Math.round(base * 100) / 100));
  }
  return scores;
}

export function generateDemoMetrics(sampleCount: number = 18): MetricsData {
  const scores = generateScoreTrend(sampleCount);
  const recentScores: ScoreEntry[] = scores
    .slice(-15)
    .map((score, i) => ({
      index: sampleCount - 15 + i + 1,
      score,
      promptPreview: DEMO_PROMPTS[(sampleCount - 15 + i) % DEMO_PROMPTS.length].slice(0, 30),
      timestamp: new Date(Date.now() - (15 - i) * 60000).toISOString(),
    }));

  const chartScores = scores.map((score, i) => ({ index: i + 1, score }));

  return {
    totalSamples: sampleCount,
    batchProgress: sampleCount % 32,
    batchSize: 32,
    trainingSteps: Math.floor(sampleCount / 32),
    averageScore: Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100,
    recentScores,
    chartScores,
  };
}

export function generateDemoGpus(): GpuInfo[] {
  return [
    { index: 0, name: "H100 80GB", utilization: 87, memoryUsed: 62, memoryTotal: 80, temperature: 72 },
    { index: 1, name: "H100 80GB", utilization: 92, memoryUsed: 68, memoryTotal: 80, temperature: 75 },
    { index: 2, name: "H100 80GB", utilization: 45, memoryUsed: 34, memoryTotal: 80, temperature: 58 },
    { index: 3, name: "H100 80GB", utilization: 78, memoryUsed: 55, memoryTotal: 80, temperature: 68 },
  ];
}

export function generateDemoConversations(): Conversation[] {
  const now = Date.now();
  return [
    {
      session_id: "openclaw-1709312400000",
      turn: 1,
      timestamp: new Date(now - 840000).toISOString(),
      user_message: "What is gradient descent? Explain like I'm 5.",
      assistant_response: "Imagine you're on a hill and you want to find the lowest point. You can't see the bottom, but you can feel which way is downhill under your feet. So you take a small step in the steepest downhill direction. Then you feel again, and take another step. You keep doing this until you can't go any lower — that's gradient descent! In math, the 'hill' is an error function, and the 'steps' are updates to your model's weights.",
      score: 0.89,
      source: "whatsapp",
    },
    {
      session_id: "openclaw-1709312400000",
      turn: 2,
      timestamp: new Date(now - 780000).toISOString(),
      user_message: "What's the learning rate then?",
      assistant_response: "The learning rate is the size of each step you take down the hill. If your learning rate is too big, you might jump over the lowest point and bounce around. If it's too small, it takes forever to get there. Finding the right learning rate is like choosing the right stride length — not too big, not too small.",
      score: 0.93,
      source: "whatsapp",
    },
    {
      session_id: "dash-abc123",
      turn: 1,
      timestamp: new Date(now - 600000).toISOString(),
      user_message: "Explain the attention mechanism in transformers.",
      assistant_response: "Think of reading a sentence: 'The cat sat on the mat because it was tired.' When you read 'it', your brain pays attention to 'cat' to understand what 'it' refers to. That's attention!\n\nIn transformers, each word creates three vectors: Query (what am I looking for?), Key (what do I contain?), and Value (what info do I provide). Attention scores are computed as:\n\nAttention(Q,K,V) = softmax(QK^T / √d_k) V\n\nThe softmax gives weights showing how much each word should 'attend to' every other word.",
      score: 0.72,
      source: "dashboard",
    },
    {
      session_id: "openclaw-1709315000000",
      turn: 1,
      timestamp: new Date(now - 420000).toISOString(),
      user_message: "What is RLHF and why is it important?",
      assistant_response: "RLHF (Reinforcement Learning from Human Feedback) is how we teach AI models to be helpful, harmless, and honest. Here's the process:\n\n1. Train a base language model on text\n2. Collect human preferences — show humans two outputs, they pick the better one\n3. Train a reward model to predict what humans would prefer\n4. Use RL (specifically PPO) to fine-tune the language model to maximize the reward\n\nIt's important because pre-training alone gives you a model that can complete text, but RLHF aligns it with human values and preferences.",
      score: 0.85,
      source: "whatsapp",
    },
    {
      session_id: "openclaw-1709315000000",
      turn: 2,
      timestamp: new Date(now - 360000).toISOString(),
      user_message: "How is GRPO different from PPO?",
      assistant_response: "Great question! PPO (Proximal Policy Optimization) uses a separate critic/value network to estimate advantages. GRPO (Group Relative Policy Optimization) simplifies this:\n\n- Instead of a critic, GRPO generates multiple responses per prompt\n- It ranks them using a reward model\n- The advantage is computed relative to the group mean\n- No need for a separate value network → less memory, simpler training\n\nThis is what OpenClaw-RL uses! Each prompt gets multiple completions, scored by a PRM, and the model learns to produce better responses.",
      score: 0.95,
      source: "whatsapp",
    },
    {
      session_id: "dash-def456",
      turn: 1,
      timestamp: new Date(now - 240000).toISOString(),
      user_message: "Write a Python function for binary search.",
      assistant_response: "```python\ndef binary_search(arr, target):\n    left, right = 0, len(arr) - 1\n    \n    while left <= right:\n        mid = (left + right) // 2\n        if arr[mid] == target:\n            return mid\n        elif arr[mid] < target:\n            left = mid + 1\n        else:\n            right = mid - 1\n    \n    return -1  # Not found\n```\n\nTime complexity: O(log n) — halves the search space each step.",
      score: 1.0,
      source: "dashboard",
    },
    {
      session_id: "openclaw-1709318000000",
      turn: 1,
      timestamp: new Date(now - 120000).toISOString(),
      user_message: "Explain backpropagation with a simple example",
      assistant_response: "Let's say you have a tiny neural network: input x=2, weight w=0.5, target y=3.\n\n1. Forward pass: prediction = x * w = 2 * 0.5 = 1.0\n2. Loss = (y - prediction)² = (3 - 1)² = 4.0\n3. Gradient: dL/dw = 2 * (prediction - y) * x = 2 * (1-3) * 2 = -8\n4. Update: w_new = w - lr * gradient = 0.5 - 0.01 * (-8) = 0.58\n\nThe prediction moves closer to the target. Repeat this many times and the weights converge to the optimal values. That's backprop!",
      score: 0.78,
      source: "whatsapp",
    },
    {
      session_id: "openclaw-1709318500000",
      turn: 1,
      timestamp: new Date(now - 60000).toISOString(),
      user_message: "What are embeddings?",
      assistant_response: "Embeddings are dense vector representations of discrete things (words, images, users) in a continuous space where similar items are close together.\n\nExample: The word 'king' might be [0.2, 0.8, -0.1, ...] and 'queen' might be [0.25, 0.79, 0.3, ...]. They're close because they share meaning. The famous result:\n\nking - man + woman ≈ queen\n\nEmbeddings let neural networks work with categorical data by converting it into numbers that preserve relationships.",
      score: 0.67,
      source: "whatsapp",
    },
  ];
}

export function generateDemoChatMessages(): ChatMessage[] {
  return [
    {
      id: "demo-1",
      role: "user",
      content: "Explain quicksort in simple terms.",
      timestamp: new Date(Date.now() - 300000),
    },
    {
      id: "demo-2",
      role: "assistant",
      content: `Quicksort works like organizing a messy deck of cards:

1. **Pick a card** (the "pivot") — say the middle one
2. **Split into two piles**: cards smaller than the pivot go left, larger go right
3. **Repeat** for each pile until every pile has 0 or 1 cards
4. **Stack them back** — left pile, pivot, right pile

\`\`\`python
def quicksort(arr):
    if len(arr) <= 1:
        return arr
    pivot = arr[len(arr) // 2]
    left = [x for x in arr if x < pivot]
    middle = [x for x in arr if x == pivot]
    right = [x for x in arr if x > pivot]
    return quicksort(left) + middle + quicksort(right)
\`\`\`

Average time: **O(n log n)**, worst case: **O(n²)** (rare with good pivot choice).`,
      score: 0.67,
      timestamp: new Date(Date.now() - 295000),
    },
    {
      id: "demo-3",
      role: "user",
      content: "Great explanation! Now write a Python function for binary search.",
      timestamp: new Date(Date.now() - 200000),
    },
    {
      id: "demo-4",
      role: "assistant",
      content: `Here's a concrete example first — searching for 7 in [1, 3, 5, 7, 9, 11]:

- Check middle (5): 7 > 5, search right half
- Check middle (9): 7 < 9, search left half
- Check middle (7): Found it!

\`\`\`python
def binary_search(arr, target):
    left, right = 0, len(arr) - 1

    while left <= right:
        mid = (left + right) // 2
        if arr[mid] == target:
            return mid
        elif arr[mid] < target:
            left = mid + 1
        else:
            right = mid - 1

    return -1  # Not found
\`\`\`

Time complexity: **O(log n)** — cuts the search space in half each step.`,
      score: 1.0,
      timestamp: new Date(Date.now() - 195000),
    },
  ];
}
