import { DurableObject } from "cloudflare:workers";
import { recordUse } from "./src/lib/usage-limit";

export { default } from "./.open-next/worker.js";

/** One shared instance counts paid API calls, so parallel requests cannot slip past the limit. */
export class UsageLimiter extends DurableObject {
  recordUse(route, ip) {
    return recordUse(this.ctx.storage, route, ip, new Date().toISOString().slice(0, 10));
  }
}
