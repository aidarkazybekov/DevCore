import { describe, expect, it } from "vitest";
import { DAILY_LIMITS } from "./api-limits";
import { recordUse, type CounterStorage } from "./usage-limit";

function memoryStorage(): CounterStorage {
  const data = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => data.get(key) as T | undefined,
    put: async (key, value) => void data.set(key, value),
    deleteAll: async () => data.clear(),
  };
}

async function callTimes(storage: CounterStorage, times: number, ip: string, day = "2026-01-01") {
  const results: boolean[] = [];
  for (let i = 0; i < times; i++) results.push(await recordUse(storage, "ask", ip, day));
  return results;
}

describe("recordUse", () => {
  it("allows one visitor up to the per-IP limit and then refuses", async () => {
    const results = await callTimes(memoryStorage(), DAILY_LIMITS.ask.perIp + 1, "1.1.1.1");
    expect(results.filter(Boolean)).toHaveLength(DAILY_LIMITS.ask.perIp);
    expect(results.at(-1)).toBe(false);
  });

  it("refuses everyone once the site-wide limit is spent", async () => {
    const storage = memoryStorage();
    let allowed = 0;
    for (let visitor = 0; visitor < DAILY_LIMITS.ask.total; visitor++) {
      allowed += (await callTimes(storage, 2, `10.0.0.${visitor}`)).filter(Boolean).length;
    }
    expect(allowed).toBe(DAILY_LIMITS.ask.total);
  });

  it("does not let a refused visitor spend the site-wide limit", async () => {
    const storage = memoryStorage();
    await callTimes(storage, DAILY_LIMITS.ask.total * 2, "1.1.1.1");
    expect(await recordUse(storage, "ask", "2.2.2.2", "2026-01-01")).toBe(true);
  });

  it("counts questions and code runs separately", async () => {
    const storage = memoryStorage();
    await callTimes(storage, DAILY_LIMITS.ask.perIp, "1.1.1.1");
    expect(await recordUse(storage, "run", "1.1.1.1", "2026-01-01")).toBe(true);
  });

  it("starts again the next day", async () => {
    const storage = memoryStorage();
    await callTimes(storage, DAILY_LIMITS.ask.perIp, "1.1.1.1");
    expect(await recordUse(storage, "ask", "1.1.1.1", "2026-01-02")).toBe(true);
  });
});
