import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DAILY_LIMITS, INPUT_LIMITS } from "@/lib/api-limits";
import { recordUse, type PaidRoute } from "@/lib/usage-limit";

const mocks = vi.hoisted(() => ({
  createMessage: vi.fn(),
  context: vi.fn(),
}));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: mocks.createMessage };
  },
}));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: mocks.context }));

import { POST as ask } from "./ask/route";
import { POST as run } from "./run/route";

const jdoodle = vi.fn();

function limiter() {
  const data = new Map<string, unknown>();
  const storage = {
    get: async <T>(key: string) => data.get(key) as T | undefined,
    put: async (key: string, value: unknown) => void data.set(key, value),
    deleteAll: async () => data.clear(),
  };
  return {
    getByName: () => ({
      recordUse: (route: PaidRoute, ip: string) => recordUse(storage, route, ip, "2026-01-01"),
    }),
  };
}

function post(body: unknown, ip = "1.1.1.1") {
  return new NextRequest("https://devcore.test/api", {
    method: "POST",
    headers: { "cf-connecting-ip": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const question = (text = "Why is String immutable?") => ({
  topicTitle: "Strings",
  context: { summary: "s", deepDive: "d", tip: "t" },
  messages: [{ role: "user", text }],
});

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  vi.stubEnv("JDOODLE_CLIENT_ID", "test");
  vi.stubEnv("JDOODLE_CLIENT_SECRET", "test");
  vi.stubGlobal("fetch", jdoodle);
  mocks.context.mockReturnValue({ env: { USAGE_LIMITER: limiter() } });
  mocks.createMessage.mockResolvedValue({ content: [{ type: "text", text: "Because." }] });
  jdoodle.mockImplementation(async () => Response.json({ output: "hi", statusCode: 0 }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("POST /api/ask", () => {
  it("answers a normal question", async () => {
    const res = await ask(post(question()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ answer: "Because." });
  });

  it("returns 429 and stops calling Claude once the visitor's daily limit is spent", async () => {
    for (let i = 0; i < DAILY_LIMITS.ask.perIp; i++) {
      expect((await ask(post(question()))).status).toBe(200);
    }
    expect((await ask(post(question()))).status).toBe(429);
    expect(mocks.createMessage).toHaveBeenCalledTimes(DAILY_LIMITS.ask.perIp);
  });

  it.each([
    ["a question that is too long", question("x".repeat(INPUT_LIMITS.question + 1))],
    ["context that is too long", { ...question(), context: { summary: "s", deepDive: "x".repeat(INPUT_LIMITS.deepDive + 1), tip: "t" } }],
    ["more questions than the UI allows", { ...question(), messages: Array(INPUT_LIMITS.questionsPerTopic + 1).fill({ role: "user", text: "q" }) }],
    ["an unknown role", { ...question(), messages: [{ role: "system", text: "q" }] }],
    ["no messages", { ...question(), messages: [] }],
    ["missing context", { topicTitle: "t", messages: question().messages }],
    ["broken JSON", "{"],
    ["null", "null"],
  ])("returns 400 without calling Claude for %s", async (_name, body) => {
    expect((await ask(post(body))).status).toBe(400);
    expect(mocks.createMessage).not.toHaveBeenCalled();
  });

  it("returns 413 without calling Claude for a huge body", async () => {
    const body = { ...question(), padding: "x".repeat(INPUT_LIMITS.bodyBytes) };
    expect((await ask(post(body))).status).toBe(413);
    expect(mocks.createMessage).not.toHaveBeenCalled();
  });

  it("refuses to call Claude when the limiter is not available", async () => {
    mocks.context.mockReturnValue({ env: {} });
    expect((await ask(post(question()))).status).toBe(503);
    mocks.context.mockImplementation(() => {
      throw new Error("not running on Cloudflare");
    });
    expect((await ask(post(question()))).status).toBe(503);
    expect(mocks.createMessage).not.toHaveBeenCalled();
  });
});

describe("POST /api/run", () => {
  it("runs normal code", async () => {
    const res = await run(post({ code: "class A {}" }));
    expect(res.status).toBe(200);
    expect((await res.json()).output).toBe("hi");
  });

  it("returns 429 and stops calling JDoodle once the visitor's daily limit is spent", async () => {
    for (let i = 0; i < DAILY_LIMITS.run.perIp; i++) {
      expect((await run(post({ code: "class A {}" }))).status).toBe(200);
    }
    expect((await run(post({ code: "class A {}" }))).status).toBe(429);
    expect(jdoodle).toHaveBeenCalledTimes(DAILY_LIMITS.run.perIp);
  });

  it.each([
    ["code that is too long", { code: "x".repeat(INPUT_LIMITS.code + 1) }, 400],
    ["missing code", {}, 400],
    ["a huge body", { code: "x".repeat(INPUT_LIMITS.bodyBytes) }, 413],
  ])("refuses %s without calling JDoodle", async (_name, body, status) => {
    expect((await run(post(body))).status).toBe(status);
    expect(jdoodle).not.toHaveBeenCalled();
  });
});
