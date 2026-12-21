import { DAILY_LIMITS } from "./api-limits";

export type PaidRoute = keyof typeof DAILY_LIMITS;

export interface CounterStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  deleteAll(): Promise<void>;
}

/** Counts one use and returns true, or returns false when a limit for `day` is spent. */
export async function recordUse(
  storage: CounterStorage,
  route: PaidRoute,
  ip: string,
  day: string
): Promise<boolean> {
  if ((await storage.get<string>("day")) !== day) {
    await storage.deleteAll();
    await storage.put("day", day);
  }

  const ipKey = `${route}:ip:${ip}`;
  const totalKey = `${route}:total`;
  const usedByIp = (await storage.get<number>(ipKey)) ?? 0;
  const usedByAll = (await storage.get<number>(totalKey)) ?? 0;
  const limit = DAILY_LIMITS[route];
  if (usedByIp >= limit.perIp || usedByAll >= limit.total) return false;

  await storage.put(ipKey, usedByIp + 1);
  await storage.put(totalKey, usedByAll + 1);
  return true;
}
