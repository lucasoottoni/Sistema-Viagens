#!/usr/bin/env bash
# Encrypt and store SUPABASE_ACCESS_TOKEN into .env.local (ciphertext only).
# Usage:
#   scripts/set-encrypted-secret.sh                  # prompt
#   scripts/set-encrypted-secret.sh 'sbp_…'          # arg (prefer prompt)
#   printf '%s' 'sbp_…' | scripts/set-encrypted-secret.sh --stdin
#
# Master key is created in macOS Keychain on first run.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${PARTIU_ENV_FILE:-$ROOT/.env.local}"
KEYCHAIN_ACCOUNT="${PARTIU_KEYCHAIN_ACCOUNT:-partiu-sistema-viagens}"
KEYCHAIN_SERVICE="${PARTIU_KEYCHAIN_SERVICE:-partiu-env-master-key}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "set-encrypted-secret: missing $ENV_FILE" >&2
  exit 1
fi

if ! security find-generic-password -a "$KEYCHAIN_ACCOUNT" -s "$KEYCHAIN_SERVICE" -w >/dev/null 2>&1; then
  MASTER="$(openssl rand -hex 32)"
  security add-generic-password -a "$KEYCHAIN_ACCOUNT" -s "$KEYCHAIN_SERVICE" -w "$MASTER" -U
  echo "set-encrypted-secret: created Keychain master key ($KEYCHAIN_SERVICE)"
else
  MASTER="$(security find-generic-password -a "$KEYCHAIN_ACCOUNT" -s "$KEYCHAIN_SERVICE" -w)"
fi

if [[ "${1:-}" == "--stdin" ]]; then
  TOKEN="$(cat)"
elif [[ -n "${1:-}" ]]; then
  TOKEN="$1"
else
  read -r -s -p "Cole o SUPABASE_ACCESS_TOKEN (não ecoa): " TOKEN
  echo
fi

TOKEN="$(printf '%s' "$TOKEN" | tr -d '\r\n')"
if [[ -z "$TOKEN" ]]; then
  echo "set-encrypted-secret: empty token" >&2
  exit 1
fi

CIPHER="$(printf '%s' "$TOKEN" | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -base64 -A -pass pass:"$MASTER")"

python3 - <<'PY' "$ENV_FILE" "$CIPHER"
import sys
path, cipher = sys.argv[1], sys.argv[2]
lines = open(path).read().splitlines()
out = []
skip_comment_block = False
for line in lines:
    if line.startswith("# Supabase CLI"):
        skip_comment_block = True
        continue
    if skip_comment_block:
        if line.startswith("#") or line.startswith("SUPABASE_ACCESS_TOKEN"):
            continue
        skip_comment_block = False
    if line.startswith("SUPABASE_ACCESS_TOKEN=") or line.startswith("SUPABASE_ACCESS_TOKEN_ENC="):
        continue
    out.append(line)
while out and not out[-1].strip():
    out.pop()
out += [
    "",
    "# Supabase CLI / Management API — ENCRYPTED (decrypt via scripts/load-secrets.sh)",
    "# Master key: macOS Keychain account=partiu-sistema-viagens service=partiu-env-master-key",
    f"SUPABASE_ACCESS_TOKEN_ENC={cipher}",
]
open(path, "w").write("\n".join(out) + "\n")
print("set-encrypted-secret: wrote SUPABASE_ACCESS_TOKEN_ENC (plaintext removed)")
PY

chmod 600 "$ENV_FILE"
# wipe shell var
TOKEN=""
CIPHER=""
MASTER=""
