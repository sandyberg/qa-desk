import type { Environment } from "./types.ts";

// The team's environments, in display order, from config: [{ id, label, aliases[] }].
// Resolves the names tickets, tests, deployments and flag files use ("Test env", "test", "UAT") to one id.
export interface EnvResolver {
  id: (name: unknown) => string | null;
  label: (eid: string) => string;
  rekey: <T>(obj: Record<string, T> | null | undefined) => Record<string, T>;
  ids: string[];
}

export function envResolver(environments: Environment[] = []): EnvResolver {
  const map = new Map<string, string>();
  for (const e of environments) for (const n of [e.id, e.label, ...(e.aliases || [])]) map.set(String(n).toLowerCase(), e.id);
  const id = (name: unknown): string | null => (name == null ? null : map.get(String(name).toLowerCase().replace(/ env(ironment)?$/, "")) || null);
  const label = (eid: string): string => environments.find((e) => e.id === eid)?.label || eid;
  /** Re-key an { name: value } object by environment id, dropping names that aren't configured. */
  const rekey = <T,>(obj: Record<string, T> | null | undefined): Record<string, T> => Object.fromEntries(Object.entries(obj || {}).map(([k, v]): [string | null, T] => [id(k), v]).filter(([k]) => k));
  return { id, label, rekey, ids: environments.map((e) => e.id) };
}
