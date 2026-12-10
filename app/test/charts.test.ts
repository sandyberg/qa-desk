// The Releases charts are HTML strings: proportions, what's printed, and what a screen reader hears.
import test from "node:test";
import assert from "node:assert/strict";
import { segBar, statesBar, casesBar, legend, statePill } from "../web/charts.ts";

test("segBar: widths follow the values, zero parts draw nothing, and the accessible name lists every part", () => {
  const h = segBar([{ cls: "passed", label: "Passed", value: 3 }, { cls: "failing", label: "Failing", value: 0 }, { cls: "dev", label: "In development", value: 1 }], { name: "Release" });
  assert.deepEqual([...h.matchAll(/class="seg rs-(\w+)" style="flex:(\d+) 1 0"/g)].map((m) => [m[1], m[2]]), [["passed", "3"], ["dev", "1"]]);
  assert.match(h, /aria-label="Release\. Passed: 3 \(75%\), In development: 1 \(25%\)"/);
  assert.match(h, /title="Passed: 3 of 4 \(75%\)"/);
  assert.doesNotMatch(h, /<b>/); // thin bars print no numbers
});

test("segBar tall: counts printed inside only where they fit (8% or more)", () => {
  const h = segBar([{ cls: "passed", label: "Passed", value: 24 }, { cls: "failing", label: "Failing", value: 1 }], { tall: true });
  assert.deepEqual([...h.matchAll(/<b>(\d+)<\/b>/g)].map((m) => m[1]), ["24"]); // 1 of 25 = 4%: too narrow, tooltip only
  assert.match(h, /class="segbar tall"/);
});

test("segBar with nothing in it is an empty, named bar; casesBar draws nothing for a ticket without cases", () => {
  assert.match(segBar([{ cls: "passed", label: "Passed", value: 0 }], { name: "Next" }), /class="segbar empty " role="img" aria-label="Next: none"/);
  assert.equal(casesBar({ state: "untested", status: "Done", total: 0, pass: 0, fail: 0, notRun: 0 }), "");
  assert.match(casesBar({ state: "failing", status: "In QA", total: 3, pass: 1, fail: 1, notRun: 1 }), /Passed: 1 \(33%\), Failed or blocked: 1 \(33%\), Not run: 1 \(33%\)/);
});

test("labels are escaped, the legend follows bar order, and a state pill has an icon and words", () => {
  assert.match(segBar([{ cls: "x", label: "<b>", value: 1 }]), /&lt;b&gt;/);
  const c = { passed: 1, testing: 0, dev: 2, failing: 0, untested: 1 };
  assert.match(statesBar(c), /rs-passed.*rs-dev.*rs-untested/);
  assert.deepEqual([...legend(c).matchAll(/rs-(\w+)"><\/span>([^<]+)/g)].map((m) => m[2]), ["Passed QA", "In development", "Closed without a QA pass"]);
  assert.equal([...legend().matchAll(/<li/g)].length, 5);
  assert.match(statePill({ state: "failing", status: "In QA", total: 1, pass: 0, fail: 1, notRun: 0 }), /<i aria-hidden="true">✕<\/i>Failing/);
});
