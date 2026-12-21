import { NextRequest, NextResponse } from "next/server";
import { INPUT_LIMITS } from "@/lib/api-limits";
import { readInput, refuseOverLimit } from "@/lib/paid-route-guard";

interface JDoodleResponse {
  output?: string;
  statusCode?: number;
  memory?: string;
  cpuTime?: string;
  error?: string;
}

function parseCode(body: unknown): string | null {
  const { code } = body as { code: unknown };
  return typeof code === "string" && code.length <= INPUT_LIMITS.code ? code : null;
}

export async function POST(request: NextRequest) {
  const clientId = process.env.JDOODLE_CLIENT_ID;
  const clientSecret = process.env.JDOODLE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return NextResponse.json(
      {
        error:
          "Code execution not configured. Set JDOODLE_CLIENT_ID and JDOODLE_CLIENT_SECRET.",
      },
      { status: 500 }
    );
  }

  const code = await readInput(request, parseCode);
  if (code instanceof Response) return code;
  const refusal = await refuseOverLimit(request, "run");
  if (refusal) return refusal;

  try {
    const started = Date.now();
    const res = await fetch("https://api.jdoodle.com/v1/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientId,
        clientSecret,
        script: code,
        language: "java",
        versionIndex: "5",
      }),
    });
    const data = (await res.json()) as JDoodleResponse;
    const elapsed = Date.now() - started;
    return NextResponse.json({
      output: data.output ?? "",
      statusCode: data.statusCode ?? null,
      cpuTime: data.cpuTime ?? null,
      memory: data.memory ?? null,
      elapsedMs: elapsed,
    });
  } catch {
    return NextResponse.json({ error: "Execution failed" }, { status: 500 });
  }
}
