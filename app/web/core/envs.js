// The team's environments, in display order, from config: [{ id, label, aliases[] }].
// Resolves the names tickets, tests, deployments and flag files use ("Test env", "test", "UAT") to one id.
export function envResolver(environments = []) {
  const map = new Map();
  for (const e of environments) for (const n of [e.id, e.label, ...(e.aliases || [])]) map.set(String(n).toLowerCase(), e.id);
  const id = (name) => (name == null ? null : map.get(String(name).toLowerCase().replace(/ env(ironment)?$/, "")) || null);
  const label = (eid) => environments.find((e) => e.id === eid)?.label || eid;
  /** Re-key an { name: value } object by environment id, dropping names that aren't configured. */
  const rekey = (obj) => Object.fromEntries(Object.entries(obj || {}).map(([k, v]) => [id(k), v]).filter(([k]) => k));
  return { id, label, rekey, ids: environments.map((e) => e.id) };
}
