#!/bin/zsh
# Registers the QA Desk native helper with Chrome (current user only).
# Re-run after moving the repo or changing Node/Claude Code install paths.
set -euo pipefail
HERE="${0:A:h}"
HOST_NAME="com.qadesk.auto_qa"
EXT_ID="abfibmaohehnbfilmplgiokcfgghklee"   # fixed by "key" in extension/manifest.json
NM_DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"

NODE_BIN="$(command -v node)" || { echo "node not found on PATH"; exit 1; }
# The helper is TypeScript (qa-helper.mts) that Node runs directly: Node 22.18+ (23.6+ on 23) strips the types by default.
"$NODE_BIN" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a >= 24 || (a === 23 && b >= 6) || (a === 22 && b >= 18) ? 0 : 1)' \
  || { echo "Node $("$NODE_BIN" --version) can't run the helper's TypeScript: install Node 22.18 or newer"; exit 1; }
CLAUDE_BIN="$(command -v claude)" || { echo "claude not found on PATH"; exit 1; }

# Chrome launches hosts with a minimal environment, so pin absolute paths.
cat > "$HERE/qa-helper.sh" <<SH
#!/bin/zsh
exec "$NODE_BIN" "$HERE/qa-helper.mts" "\$@"
SH
chmod 755 "$HERE/qa-helper.sh"

GH_BIN="$(command -v gh || true)"   # optional: lets QA Desk artifacts read code (gh auth login)
printf '{\n  "claudePath": "%s",\n  "ghPath": "%s"\n}\n' "$CLAUDE_BIN" "${GH_BIN:-gh}" > "$HERE/host-config.json"

mkdir -p "$NM_DIR"
cat > "$NM_DIR/$HOST_NAME.json" <<JSON
{
  "name": "$HOST_NAME",
  "description": "QA Desk Auto QA native helper",
  "path": "$HERE/qa-helper.sh",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/"]
}
JSON

echo "Installed $HOST_NAME"
echo "  host manifest: $NM_DIR/$HOST_NAME.json"
echo "  helper:        $HERE/qa-helper.sh (node: $NODE_BIN)"
echo "  claude:        $CLAUDE_BIN"
echo "  gh:            ${GH_BIN:-not found (code checks in QA Desk artifacts need gh)}"
