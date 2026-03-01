import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { messages, sessionId } = body;

    const baseUrl = process.env.SGLANG_BASE_URL || "http://localhost:30000/v1";
    const apiKey = process.env.SGLANG_API_KEY || "my-openclaw-rl-key-2024";
    const model = process.env.MODEL_NAME || "qwen3-4b";

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "X-Session-Id": sessionId || "",
        "X-Turn-Type": "main",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.6,
        max_tokens: 4096,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      return NextResponse.json(
        { error: `SGLang error: ${response.status} ${error}` },
        { status: response.status }
      );
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || "";

    return NextResponse.json({ content });
  } catch (error) {
    return NextResponse.json(
      { error: `Failed to connect to SGLang: ${error}` },
      { status: 502 }
    );
  }
}
