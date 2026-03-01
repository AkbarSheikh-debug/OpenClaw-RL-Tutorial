#!/usr/bin/env python3
"""
Interactive multi-turn chat client for OpenClaw-RL.

Each conversation is tracked with a session ID so the RL training loop
can evaluate multi-turn quality via the PRM (Process Reward Model).

Usage:
    python3 chat.py
    python3 chat.py --base-url http://localhost:30000/v1 --api-key my-key

Commands during chat:
    quit/exit    - End the session
    new          - Start a new conversation (fresh session ID)
"""
import os
import json
import uuid
import sys
import argparse

try:
    from openai import OpenAI
except ImportError:
    print("Installing openai package...")
    os.system("pip install -q openai")
    from openai import OpenAI


def main():
    parser = argparse.ArgumentParser(description="OpenClaw-RL Chat Client")
    parser.add_argument(
        "--base-url",
        default=os.environ.get("OPENCLAW_BASE_URL", "http://localhost:30000/v1"),
        help="API base URL (default: http://localhost:30000/v1)",
    )
    parser.add_argument(
        "--api-key",
        default=os.environ.get("SGLANG_API_KEY", "my-openclaw-rl-key-2024"),
        help="API key",
    )
    parser.add_argument(
        "--model",
        default=os.environ.get("OPENCLAW_MODEL", "qwen3-4b"),
        help="Model name (default: qwen3-4b)",
    )
    parser.add_argument(
        "--temperature",
        type=float,
        default=0.6,
        help="Sampling temperature (default: 0.6)",
    )
    parser.add_argument(
        "--max-tokens",
        type=int,
        default=4096,
        help="Max response tokens (default: 4096)",
    )
    args = parser.parse_args()

    client = OpenAI(base_url=args.base_url, api_key=args.api_key)
    messages = []
    session_id = str(uuid.uuid4())
    turn = 0

    print(f"OpenClaw-RL Chat | Session: {session_id[:8]}")
    print(f"API: {args.base_url}")
    print(f"Model: {args.model}")
    print("Commands: 'quit' to exit, 'new' to start fresh")
    print("=" * 50)

    while True:
        try:
            user_input = input("\nYou: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nGoodbye!")
            break

        if not user_input:
            continue
        if user_input.lower() in ("quit", "exit"):
            print("Goodbye!")
            break
        if user_input.lower() in ("new", "newsession"):
            messages = []
            session_id = str(uuid.uuid4())
            turn = 0
            print(f"\nNew session: {session_id[:8]}")
            continue

        messages.append({"role": "user", "content": user_input})
        turn += 1

        try:
            response = client.chat.completions.create(
                model=args.model,
                messages=messages,
                temperature=args.temperature,
                max_tokens=args.max_tokens,
                extra_headers={
                    "X-Session-Id": session_id,
                    "X-Turn-Type": "main",
                },
            )
            content = response.choices[0].message.content or ""
            messages.append({"role": "assistant", "content": content})

            # Show reasoning content if the model returns it
            reasoning = getattr(
                response.choices[0].message, "reasoning_content", None
            )
            if reasoning:
                print(f"\n[Thinking] {reasoning[:300]}...")

            print(f"\nAI: {content}")
            print(f"\n  [Turn {turn} | Session {session_id[:8]}]")
        except Exception as e:
            print(f"\nError: {e}")
            messages.pop()


if __name__ == "__main__":
    main()
