// Release readiness charts for the Releases tab: segmented horizontal bars drawn as plain HTML (no chart library), so
// they follow the page's styles. Colour always comes with a label (legend, pill, tooltip) and the numbers stay in the
// tables next to them, so nothing depends on telling colours apart.
import { esc } from "./core/md.ts";
import { READINESS, type ReadinessState, type StateCounts, type TicketReadiness } from "./core/readiness.ts";

export interface BarPart {
  /** CSS class suffix: rs-<cls> sets the colour */
  cls: string;
  label: string;
  value: number;
}

const pct = (n: number, of: number) => `${Math.round((n / of) * 100)}%`;

/**
 * One whole split into parts. `tall` (28px) prints each part's count inside when it fits; thin (8px) prints nothing.
 * Every part has a tooltip and the bar an accessible name listing every part.
 */
export function segBar(parts: BarPart[], { tall = false, name = "" }: { tall?: boolean; name?: string } = {}): string {
  const total = parts.reduce((n, p) => n + p.value, 0);
  const shown = parts.filter((p) => p.value > 0);
  const words = shown.map((p) => `${p.label}: ${p.value} (${pct(p.value, total)})`).join(", ");
  if (!total) return `<div class="segbar empty ${tall ? "tall" : ""}" role="img" aria-label="${esc(name ? `${name}: none` : "none")}"></div>`;
  return `<div class="segbar ${tall ? "tall" : ""}" role="img" aria-label="${esc(name ? `${name}. ${words}` : words)}">${shown
    .map((p) => `<span class="seg rs-${esc(p.cls)}" style="flex:${p.value} 1 0" title="${esc(`${p.label}: ${p.value} of ${total} (${pct(p.value, total)})`)}">${tall && p.value / total >= 0.08 ? `<b>${p.value}</b>` : ""}</span>`)
    .join("")}</div>`;
}

/** The tickets of a release by readiness, in READINESS order. */
export const statesBar = (c: StateCounts, o: { tall?: boolean; name?: string } = {}) => segBar(READINESS.map((r) => ({ cls: r.id, label: r.label, value: c[r.id] })), o);

/** A ticket's test cases: passed, failing, not run. Nothing for a ticket with no cases (its text says so). */
export const casesBar = (t: TicketReadiness, name = "") =>
  !t.total ? "" : segBar([{ cls: "passed", label: "Passed", value: t.pass }, { cls: "failing", label: "Failed or blocked", value: t.fail }, { cls: "notrun", label: "Not run", value: t.notRun }], { name });

/** The legend, in bar order, with the hint as a tooltip. Only states that occur, unless `all`. */
export function legend(c: StateCounts | null = null): string {
  return `<ul class="seglegend">${READINESS.filter((r) => !c || c[r.id]).map((r) => `<li title="${esc(r.hint)}"><span class="sw rs-${r.id}"></span>${esc(r.label)}</li>`).join("")}</ul>`;
}

const ICON: Record<ReadinessState, string> = { passed: "✓", testing: "◐", dev: "○", failing: "✕", untested: "!" };
/** A state as a pill: icon + words, never colour alone. */
export const statePill = (t: TicketReadiness) => {
  const r = READINESS.find((x) => x.id === t.state)!;
  return `<span class="rs-pill rs-${t.state}" title="${esc(r.hint)}"><i aria-hidden="true">${ICON[t.state]}</i>${esc(r.label)}</span>`;
};
