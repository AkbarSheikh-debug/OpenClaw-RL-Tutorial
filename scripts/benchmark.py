#!/usr/bin/env python3
"""
Before/after benchmark for OpenClaw-RL training.

Sends 10 test prompts to the model and saves responses to a JSONL file.
Run before and after training to compare how the model changes.

Usage:
    python3 benchmark.py before        # Save pre-training responses
    python3 benchmark.py after         # Save post-training responses
    python3 benchmark.py compare       # Compare the two most recent runs
"""
import os
import json
import time
import sys
import glob
import argparse

try:
    from openai import OpenAI
except ImportError:
    os.system("pip install -q openai")
    from openai import OpenAI


PROMPTS = [
    "Explain quicksort in simple terms.",
    "Write a haiku about machine learning.",
    "What are the pros and cons of Python vs Rust?",
    "Explain the concept of recursion to a 10-year-old.",
    "Write a Python function to check if a string is a palindrome.",
    "What is reinforcement learning and why does it matter?",
    "Summarize the key ideas of the Attention Is All You Need paper.",
    "Explain Docker containers in one paragraph.",
    "What are three common mistakes beginners make in Git?",
    "Write a brief comparison of REST vs GraphQL APIs.",
]

RESULTS_DIR = os.environ.get("BENCHMARK_RESULTS_DIR", "/workspace/OpenClaw-RL/openclaw-rl/results/benchmark")


def run_benchmark(label, base_url, api_key, model):
    """Run the benchmark and save results."""
    client = OpenAI(base_url=base_url, api_key=api_key)
    os.makedirs(RESULTS_DIR, exist_ok=True)

    timestamp = time.strftime("%Y%m%d_%H%M%S")
    outfile = f"{RESULTS_DIR}/benchmark_{label}_{timestamp}.jsonl"

    print(f"Running benchmark: {label}")
    print(f"Output: {outfile}")
    print(f"API: {base_url}")
    print("=" * 50)

    with open(outfile, "w") as f:
        for i, prompt in enumerate(PROMPTS, 1):
            print(f"  [{i}/10] {prompt[:50]}...")
            try:
                start = time.time()
                resp = client.chat.completions.create(
                    model=model,
                    messages=[{"role": "user", "content": prompt}],
                    temperature=0.6,
                    max_tokens=1024,
                )
                elapsed = time.time() - start
                content = resp.choices[0].message.content or ""
                record = {
                    "label": label,
                    "prompt": prompt,
                    "response": content,
                    "latency_s": round(elapsed, 2),
                    "tokens": resp.usage.completion_tokens if resp.usage else None,
                    "timestamp": timestamp,
                }
                f.write(json.dumps(record) + "\n")
                print(f"         Done ({elapsed:.1f}s, {len(content)} chars)")
            except Exception as e:
                print(f"         Error: {e}")
                f.write(
                    json.dumps({"label": label, "prompt": prompt, "error": str(e)})
                    + "\n"
                )

    print(f"\nSaved to: {outfile}")
    return outfile


def compare_runs():
    """Compare the two most recent benchmark files."""
    files = sorted(glob.glob(f"{RESULTS_DIR}/benchmark_*.jsonl"))
    if len(files) < 2:
        print(f"Need at least 2 benchmark files to compare. Found {len(files)}.")
        print(f"Run: python3 benchmark.py before")
        print(f"Then: python3 benchmark.py after")
        return

    file_a, file_b = files[-2], files[-1]
    print(f"Comparing:")
    print(f"  A: {os.path.basename(file_a)}")
    print(f"  B: {os.path.basename(file_b)}")
    print("=" * 70)

    with open(file_a) as fa, open(file_b) as fb:
        records_a = [json.loads(line) for line in fa if line.strip()]
        records_b = [json.loads(line) for line in fb if line.strip()]

    for ra, rb in zip(records_a, records_b):
        if "error" in ra or "error" in rb:
            continue
        print(f"\nPrompt: {ra['prompt'][:60]}...")
        print(f"  [{ra.get('label', 'A')}] ({ra['latency_s']}s, {ra.get('tokens', '?')} tokens)")
        print(f"    {ra['response'][:150]}...")
        print(f"  [{rb.get('label', 'B')}] ({rb['latency_s']}s, {rb.get('tokens', '?')} tokens)")
        print(f"    {rb['response'][:150]}...")
        print()

    # Summary stats
    latencies_a = [r["latency_s"] for r in records_a if "latency_s" in r]
    latencies_b = [r["latency_s"] for r in records_b if "latency_s" in r]
    tokens_a = [r["tokens"] for r in records_a if r.get("tokens")]
    tokens_b = [r["tokens"] for r in records_b if r.get("tokens")]

    print("=" * 70)
    print("Summary:")
    if latencies_a:
        print(f"  {records_a[0].get('label', 'A')}: avg latency {sum(latencies_a)/len(latencies_a):.1f}s, avg tokens {sum(tokens_a)/len(tokens_a):.0f}" if tokens_a else "")
    if latencies_b:
        print(f"  {records_b[0].get('label', 'B')}: avg latency {sum(latencies_b)/len(latencies_b):.1f}s, avg tokens {sum(tokens_b)/len(tokens_b):.0f}" if tokens_b else "")


def main():
    parser = argparse.ArgumentParser(description="OpenClaw-RL Benchmark")
    parser.add_argument(
        "command",
        nargs="?",
        default="before",
        choices=["before", "after", "compare"],
        help="'before' or 'after' to run benchmark, 'compare' to diff results",
    )
    parser.add_argument(
        "--base-url",
        default=os.environ.get("OPENCLAW_BASE_URL", "http://localhost:30000/v1"),
    )
    parser.add_argument(
        "--api-key",
        default=os.environ.get("SGLANG_API_KEY", "my-openclaw-rl-key-2024"),
    )
    parser.add_argument(
        "--model",
        default=os.environ.get("OPENCLAW_MODEL", "qwen3-4b"),
    )
    args = parser.parse_args()

    if args.command == "compare":
        compare_runs()
    else:
        run_benchmark(args.command, args.base_url, args.api_key, args.model)


if __name__ == "__main__":
    main()
