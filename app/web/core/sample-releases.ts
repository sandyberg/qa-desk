// Made-up release history for the public demo, whose demo shop has only a deploy or two. Only built when the config asks
// for it (releases.sampleHistory), always marked `sample: true`, and the page labels it "Sample". Ticket keys are DEMO-n
// so they can never be mistaken for, or collide with, the team's own Jira tickets. Deterministic: same seed, same output.
import type { ReleaseSnapshot, ReadinessState, TicketReadiness } from "./readiness.ts";

const FEATURES = [
  "Guest checkout", "Saved addresses", "Order history page", "Gift cards at checkout", "Wishlist sharing", "Low-stock badge",
  "Size guide on product pages", "Faster search suggestions", "Returns label download", "Coupon stacking rules",
  "Shipping estimate in cart", "Email receipt redesign", "Product reviews sort", "Account deletion", "Back-in-stock alerts",
  "Cart quantity limits", "Address autocomplete", "Store pickup option", "Price drop emails", "Two-step sign-in",
];

/** Small seeded PRNG (mulberry32), so builds are reproducible. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STATUS: Record<ReadinessState, string> = { passed: "Ready for Release", testing: "In QA", failing: "In QA", dev: "In Progress", untested: "Done" };

function readiness(state: ReadinessState, total: number, r: () => number): TicketReadiness {
  if (state === "passed") return { state, status: STATUS[state], total, pass: total, fail: 0, notRun: 0 };
  if (state === "failing") { const fail = 1 + Math.floor(r() * Math.min(2, total)); const pass = Math.max(0, total - fail - (r() < 0.5 ? 1 : 0)); return { state, status: STATUS[state], total, pass, fail, notRun: total - fail - pass }; }
  if (state === "testing") { const pass = Math.floor(r() * total); return { state, status: STATUS[state], total, pass, fail: 0, notRun: total - pass }; }
  if (state === "untested") { const pass = Math.floor(r() * total); return { state, status: STATUS[state], total, pass, fail: 0, notRun: total - pass }; }
  return { state, status: STATUS[state], total, pass: 0, fail: 0, notRun: total };
}

/**
 * `count` past releases, one every `everyDays` days before `now`, newest first. Older releases ship with more tickets
 * untested, newer ones better: the trend a team adopting QA Desk would hope to see.
 */
export function sampleReleases({ now, count = 6, everyDays = 12, seed = 7 }: { now: string; count?: number; everyDays?: number; seed?: number }): ReleaseSnapshot[] {
  const r = rng(seed), out: ReleaseSnapshot[] = [];
  let n = 101, f = 0;
  for (let i = 0; i < count; i++) {
    const at = new Date(Date.parse(now) - (i + 1) * everyDays * 864e5).toISOString();
    const quality = 0.95 - (i / Math.max(1, count - 1)) * 0.5; // newest ~95% passed, oldest ~45%
    const tickets = Array.from({ length: 3 + Math.floor(r() * 4) }, () => {
      const total = 2 + Math.floor(r() * 4), x = r();
      const state: ReadinessState = x < quality ? "passed" : x < quality + (1 - quality) * 0.4 ? "testing" : x < quality + (1 - quality) * 0.65 ? "failing" : x < quality + (1 - quality) * 0.8 ? "dev" : "untested";
      const then = readiness(state, total, r);
      // Since then most were finished; a few shipped and were closed without ever passing.
      const now_ = state === "passed" || r() < 0.7 ? { ...readiness("passed", total, r), status: "Done" } : readiness("untested", total, r);
      return { key: `DEMO-${n++}`, summary: FEATURES[f++ % FEATURES.length]!, then, now: now_ };
    });
    const sha = Math.floor(r() * 0xfffffff).toString(16).padStart(7, "0");
    out.push({ id: `sample@${sha}`, at, deploy: { repo: "sample/shop", sha, createdAt: at, url: null }, versions: [], tickets, sample: true });
  }
  return out;
}
