import { getCloudflareContext } from "@opennextjs/cloudflare";
import { INPUT_LIMITS } from "./api-limits";
import type { PaidRoute } from "./usage-limit";

declare global {
  interface CloudflareEnv {
    USAGE_LIMITER?: {
      getByName(name: string): {
        recordUse(route: PaidRoute, ip: string): Promise<boolean>;
      };
    };
  }
}

export function errorResponse(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

/** Parses the body with `parse`, stopping early if it is larger than the limit. */
export async function readInput<T>(
  request: Request,
  parse: (body: unknown) => T | null
): Promise<T | Response> {
  const text = await readText(request, INPUT_LIMITS.bodyBytes);
  if (text === null) return errorResponse(413, "Request is too large");
  try {
    const input = parse(JSON.parse(text));
    if (input !== null) return input;
  } catch {
    // not JSON
  }
  return errorResponse(400, "Invalid request");
}

/** Returns the refusal to send, or null when the paid call may go ahead. */
export async function refuseOverLimit(
  request: Request,
  route: PaidRoute
): Promise<Response | null> {
  if (process.env.NODE_ENV === "development") return null;

  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  try {
    const limiter = getCloudflareContext().env.USAGE_LIMITER;
    if (!limiter) throw new Error("USAGE_LIMITER binding is missing");
    if (await limiter.getByName("global").recordUse(route, ip)) return null;
  } catch (err) {
    console.error("Usage limiter error:", err);
    return errorResponse(503, "Service is temporarily unavailable");
  }
  return errorResponse(429, "Daily limit reached. Try again tomorrow.");
}

async function readText(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}
