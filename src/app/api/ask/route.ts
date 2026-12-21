import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { INPUT_LIMITS } from "@/lib/api-limits";
import { readInput, refuseOverLimit } from "@/lib/paid-route-guard";

const SYSTEM_PROMPT = `You are a senior Java engineer helping a backend developer prepare for technical interviews.
The developer has ~3 years of Spring Boot experience but is rebuilding Java fundamentals.
Answer concisely but with depth. Focus on internals, gotchas, and interview-relevant details.
Keep answers under 300 words.`;

interface AskInput {
  topicTitle: string;
  context: { summary: string; deepDive: string; tip: string };
  messages: { role: "user" | "assistant"; text: string }[];
}

function isText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length <= maxLength;
}

function parseAskInput(body: unknown): AskInput | null {
  const { topicTitle, context, messages } = body as AskInput;
  const valid =
    isText(topicTitle, INPUT_LIMITS.title) &&
    isText(context.summary, INPUT_LIMITS.summary) &&
    isText(context.deepDive, INPUT_LIMITS.deepDive) &&
    isText(context.tip, INPUT_LIMITS.tip) &&
    Array.isArray(messages) &&
    messages.length < INPUT_LIMITS.questionsPerTopic * 2 &&
    messages.at(-1)?.role === "user" &&
    messages.filter((m) => m.role === "user").length <= INPUT_LIMITS.questionsPerTopic &&
    messages.every(
      (m) =>
        (m.role === "user" && isText(m.text, INPUT_LIMITS.question)) ||
        (m.role === "assistant" && isText(m.text, INPUT_LIMITS.answer))
    );
  return valid ? { topicTitle, context, messages } : null;
}

export async function POST(request: NextRequest) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "ANTHROPIC_API_KEY not configured. Add it to .env.local" },
      { status: 500 }
    );
  }

  const input = await readInput(request, parseAskInput);
  if (input instanceof Response) return input;
  const refusal = await refuseOverLimit(request, "ask");
  if (refusal) return refusal;

  try {
    const { topicTitle, context, messages } = input;
    const client = new Anthropic({ apiKey });
    const contextBlock = `Current topic: ${topicTitle}\nSummary: ${context.summary}\nKey details: ${context.deepDive}\nTip: ${context.tip}`;
    const anthropicMessages = messages.map((m) => ({
      role: m.role,
      content: m.text,
    }));

    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 500,
      system: `${SYSTEM_PROMPT}\n\nContext:\n${contextBlock}`,
      messages: anthropicMessages,
    });

    const answer =
      response.content[0].type === "text" ? response.content[0].text : "";
    return NextResponse.json({ answer });
  } catch (err) {
    console.error("Ask API error:", err);
    return NextResponse.json(
      { error: "Failed to get response" },
      { status: 500 }
    );
  }
}
