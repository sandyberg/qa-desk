// promptfoo grading provider for llm-rubric: Claude on the tester's own login, with no tools, answering in promptfoo's
// {pass, score, reason} shape. No API key, so promptfoo's default (OpenAI) grader is never used.
import type { ApiProvider, ProviderResponse } from "promptfoo";
import { runClaude } from "./lib.ts";

const SCHEMA = {
  type: "object",
  required: ["pass", "score", "reason"],
  properties: { pass: { type: "boolean" }, score: { type: "number" }, reason: { type: "string" } },
};

export default class ClaudeGrader implements ApiProvider {
  id(): string {
    return "qa-desk:claude-grader";
  }

  async callApi(prompt: string): Promise<ProviderResponse> {
    try {
      const { output, costUsd } = await runClaude({ prompt, schema: SCHEMA });
      return { output: JSON.stringify(output), cost: costUsd };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }
}
