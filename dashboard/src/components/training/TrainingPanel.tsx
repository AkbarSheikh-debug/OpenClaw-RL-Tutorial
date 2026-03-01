"use client";

import SampleProgress from "./SampleProgress";
import ScoreChart from "./ScoreChart";
import TrainingLog from "./TrainingLog";
import GpuMonitor from "./GpuMonitor";

export default function TrainingPanel() {
  return (
    <div className="space-y-4">
      <h2 className="font-serif text-xl text-foreground">Training Monitor</h2>
      <SampleProgress />
      <ScoreChart />
      <TrainingLog />
      <GpuMonitor />
    </div>
  );
}
