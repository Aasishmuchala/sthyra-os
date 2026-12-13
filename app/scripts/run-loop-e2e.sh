#!/usr/bin/env bash
# The conversation loop end to end, on a scripted model (T28, T30): `bash scripts/run-loop-e2e.sh` from app/.
#
# Runs electron/conversation/e2e.test.ts (the real loop, the SDK's real query and Claude Code program, the real Guard
# in stand-in mode, a fake Messages API from guard/tests/e2e/) inside `sandbox-exec` with a profile that refuses every
# outbound connection except to this machine, and every name lookup, so nothing can leave the Mac. Without
# sandbox-exec it refuses to run. A canary checks the sandbox is in force before anything starts (the test checks again).
#
# It installs and downloads nothing: it needs guard/.venv (`uv sync --frozen` in guard/) and app/node_modules as they
# are. Everything the run makes goes to a fresh temp folder, removed when the run passes. The test's summary is kept in
# .router/logs/t28-observed.json and the fake's log in .router/logs/t28-fake-anthropic.jsonl (no key or token in
# either: SHA-256 digests only). The last line is `loop e2e: ok` only when every check passed and no process the run
# started is left.
#
# The scripted Coordinator leaves `run_in_background` out of its hand-overs, as a model may (the program's default,
# which runs them in the background unless background tasks are off, as the loop turns them off). With
# STHYRA_LOOP_E2E_HAND_OVER=foreground it says `false` on every hand-over (T28's script); with `background`, `true`.

set -uo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_DIR="$(cd "$APP_DIR/.." && pwd)"
LOGS="$REPO_DIR/.router/logs"
PY="$REPO_DIR/guard/.venv/bin/python"
FAKE="$REPO_DIR/guard/tests/e2e/fake_anthropic.py"
SANDBOX_EXEC=/usr/bin/sandbox-exec

fail() {
  echo "loop e2e: FAILED: $*"
  exit 1
}

if [ "$(uname -s)" != "Darwin" ] || [ ! -x "$SANDBOX_EXEC" ]; then
  echo "loop e2e: refused: sandbox-exec is missing, so the run could not be kept on this machine. Nothing was started."
  exit 2
fi
[ -x "$PY" ] || fail "the Guard's environment is missing ($PY); run 'uv sync --frozen' in guard/ first"
[ -f "$FAKE" ] || fail "the fake Messages API is missing ($FAKE)"

# Node 22.19 or later (vitest's undici needs it); the shell's default may be older.
node_ok() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)' 2>/dev/null; }
NODE="$(command -v node || true)"
if [ -z "$NODE" ] || ! node_ok "$NODE"; then
  NODE=""
  for candidate in "$HOME"/.nvm/versions/node/v2[2-9]*/bin/node; do
    if [ -x "$candidate" ] && node_ok "$candidate"; then NODE="$candidate"; fi
  done
fi
[ -n "$NODE" ] || fail "Node 22.19 or later is needed (app/.nvmrc)"
NODE_BIN="$(dirname "$NODE")"
VITEST="$APP_DIR/node_modules/vitest/vitest.mjs"
[ -f "$VITEST" ] || fail "app/node_modules is missing vitest; run npm ci in app/ first"

mkdir -p "$LOGS"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/sthyra-loop-e2e.XXXXXX")" || fail "no temp folder"
WORK="$(cd "$WORK" && pwd -P)"
PROFILE="$WORK/loopback-only.sb"

# Outbound: only to this machine's own addresses ("localhost" in a sandbox profile: loopback and the Mac's own
# addresses, which never leave it), and local sockets except the system's name resolver, so no lookup goes out either.
cat > "$PROFILE" <<'EOF'
(version 1)
(allow default)
(deny network-outbound)
(allow network-outbound (remote ip "localhost:*"))
(allow network-outbound (remote unix-socket))
(deny network-outbound (remote unix-socket (path-literal "/private/var/run/mDNSResponder")))
(deny network-outbound (remote unix-socket (path-literal "/var/run/mDNSResponder")))
EOF

CANARY="$("$SANDBOX_EXEC" -f "$PROFILE" "$PY" "$FAKE" --canary 2>&1)"
echo "sandbox $CANARY"
case "$CANARY" in
  *"network=denied lookup=denied"* | *"network=denied lookup=absent"*) ;;
  *) fail "the sandbox did not refuse a connection off this machine ($CANARY); nothing was started" ;;
esac

HAND_OVER="${STHYRA_LOOP_E2E_HAND_OVER:-program-default}"
STARTED_AT="$(date '+%Y-%m-%d %H:%M:%S')"
echo "loop e2e: running in $WORK, hand-overs $HAND_OVER (log: .router/logs/t28-loop-e2e.log)"
(
  cd "$APP_DIR" || exit 1
  env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL -u CLAUDE_CONFIG_DIR \
    PATH="$NODE_BIN:$PATH" STHYRA_LOOP_E2E=1 STHYRA_LOOP_E2E_DIR="$WORK" STHYRA_LOOP_E2E_HAND_OVER="$HAND_OVER" \
    "$SANDBOX_EXEC" -f "$PROFILE" "$NODE" "$VITEST" run electron/conversation/e2e.test.ts --maxWorkers=2 --reporter=verbose
) > "$LOGS/t28-loop-e2e.log" 2>&1
STATUS=$?
grep -E "^\s*(✓|×|↓|✗)|Test Files|Tests  |FAIL|AssertionError|Error:" "$LOGS/t28-loop-e2e.log" | sed 's/^/  /' | head -60

# Processes the run started carry the temp folder in their command line (the Guard's data folder, the fake's log, the
# program's debug log). Any left is stopped here, by pid, and fails the run.
LEFT="$(pgrep -f "$WORK" || true)"
if [ -n "$LEFT" ]; then
  echo "left running:"
  ps -o pid=,command= -p $(echo "$LEFT" | tr '\n' ' ') | cut -c1-200 | sed 's/^/  /'
  kill $LEFT 2>/dev/null
  sleep 2
  kill -9 $LEFT 2>/dev/null
fi

[ -f "$WORK/observed.json" ] && cp "$WORK/observed.json" "$LOGS/t28-observed.json"
[ -f "$WORK/fake-anthropic.jsonl" ] && cp "$WORK/fake-anthropic.jsonl" "$LOGS/t28-fake-anthropic.jsonl"

if [ -f "$WORK/observed.json" ]; then
  "$NODE" -e '
    const o = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const show = (title, value) => console.log(`${title}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
    show("program", o.programVersion);
    console.log("requests the program sent (through the relay):");
    for (const line of o.requestsTheProgramSent) console.log(`  ${line}`);
    console.log("calls the fake got (from the Guard):");
    for (const line of o.requestsTheFakeGot) console.log(`  ${line}`);
    show("program debug log, outside hosts named in connection errors", o.programDebugOutbound);
  ' "$WORK/observed.json"
fi

# What the sandbox refused, if this macOS writes it down (it may not report network refusals of a sandbox-exec profile).
DENIALS="$(/usr/bin/log show --start "$STARTED_AT" --style compact --predicate 'sender == "Sandbox"' 2>/dev/null | grep "deny(1) network-outbound" || true)"
echo "sandbox refusals of a connection written to the system log: $(printf '%s' "$DENIALS" | grep -c . || true)"
[ -n "$DENIALS" ] && printf '%s\n' "$DENIALS" | cut -c1-200 | sed 's/^/  /' | head -20

if [ "$STATUS" -ne 0 ]; then
  echo "kept for a look: $WORK"
  fail "the test failed (exit $STATUS); see .router/logs/t28-loop-e2e.log"
fi
if ! grep -qE "Tests +[0-9]+ passed" "$LOGS/t28-loop-e2e.log" || grep -qE "skipped|[0-9]+ failed" <(grep -E "Tests +" "$LOGS/t28-loop-e2e.log"); then
  echo "kept for a look: $WORK"
  fail "the test did not run every check (was it skipped?); see .router/logs/t28-loop-e2e.log"
fi
if [ -n "$LEFT" ]; then
  echo "kept for a look: $WORK"
  fail "processes the run started were left running"
fi
rm -rf "$WORK"
echo "loop e2e: ok"
