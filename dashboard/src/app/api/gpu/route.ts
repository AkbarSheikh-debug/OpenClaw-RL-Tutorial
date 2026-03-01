import { NextResponse } from "next/server";

export async function GET() {
  try {
    const baseUrl = process.env.RUNPOD_BASE_URL || "http://localhost:8080";

    const response = await fetch(`${baseUrl}/gpu`, {
      next: { revalidate: 0 },
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `GPU endpoint error: ${response.status}` },
        { status: response.status }
      );
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: `Failed to connect to GPU endpoint: ${error}` },
      { status: 502 }
    );
  }
}
