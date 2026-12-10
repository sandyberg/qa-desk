// promptfoo provider: "the model under test" is QA Desk's whole build-test-cases pipeline, not a bare prompt. The test's
// `vars.test` names the ticket; the output is JSON with the ticket (for the grader), the summary and the cases.
import type { ApiProvider, CallApiContextParams, ProviderResponse } from "promptfoo";
import { generate, ticketText } from "./lib.ts";

export default class BuildTestCasesProvider implements ApiProvider {
  id(): string {
    return "qa-desk:build-test-cases";
  }

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    try {
      const g = await generate(context!.vars.test as string);
      return {
        output: JSON.stringify({ ticket: ticketText(g.ticket), summary: g.summary, cases: g.cases, rejected: g.rejected, _ticket: g.ticket }),
        cost: g.costUsd,
        latencyMs: g.durationMs,
      };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }
}
