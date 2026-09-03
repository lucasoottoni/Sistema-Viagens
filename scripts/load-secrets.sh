#!/usr/bin/env bash
# Decrypt local secrets for agent/CLI use.
#
# Usage (from repo root, bash or zsh):
#   source scripts/load-secrets.sh
#   eval "$(bash scripts/load-secrets.sh --export)"
#
# Design:
# - Ciphertext in .env.local → SUPABASE_ACCESS_TOKEN_ENC (gitignored)
# - Master key in macOS Keychain (not in the repo)
# - Does not print secret values (except --export as shell assignment)

set -euo pipefail

_partiu_script_dir() {
  if [[ -n "${BASH_SOURCE[0]:-}" ]]; then
    cd "$(dirname "${BASH_SOURCE[0]}")" && pwd
  elif [[ -n "${ZSH_VERSION:-}" ]]; then
    local source_path="${(%):-%x}"
    cd "$(dirname "$source_path")" && pwd
  else
    cd "$(dirname "$0")" && pwd
  fi
}

ROOT="$(cd "$(_partiu_script_dir)/.." && pwd)"
ENV_FILE="${PARTIU_ENV_FILE:-$ROOT/.env.local}"
KEYCHAIN_ACCOUNT="${PARTIU_KEYCHAIN_ACCOUNT:-partiu-sistema-viagens}"
KEYCHAIN_SERVICE="${PARTIU_KEYCHAIN_SERVICE:-partiu-env-master-key}"

mode="source"
if [[ "${1:-}" == "--export" ]]; then
  mode="export"
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "load-secrets: missing $ENV_FILE" >&2
  return 1 2>/dev/null || exit 1
fi

if ! command -v security >/dev/null 2>&1; then
  echo "load-secrets: macOS 'security' CLI required" >&2
  return 1 2>/dev/null || exit 1
fi

MASTER="$(security find-generic-password -a "$KEYCHAIN_ACCOUNT" -s "$KEYCHAIN_SERVICE" -w 2>/dev/null || true)"
if [[ -z "${MASTER}" ]]; then
  echo "load-secrets: master key not found in Keychain ($KEYCHAIN_ACCOUNT / $KEYCHAIN_SERVICE)" >&2
  return 1 2>/dev/null || exit 1
fi

ENC_LINE="$(grep -E '^SUPABASE_ACCESS_TOKEN_ENC=' "$ENV_FILE" | head -1 || true)"
if [[ -z "$ENC_LINE" ]]; then
  PLAIN_LINE="$(grep -E '^SUPABASE_ACCESS_TOKEN=' "$ENV_FILE" | head -1 || true)"
  if [[ -n "$PLAIN_LINE" ]]; then
    TOKEN="${PLAIN_LINE#SUPABASE_ACCESS_TOKEN=}"
  else
    echo "load-secrets: no SUPABASE_ACCESS_TOKEN_ENC in $ENV_FILE" >&2
    return 1 2>/dev/null || exit 1
  fi
else
  CIPHER="${ENC_LINE#SUPABASE_ACCESS_TOKEN_ENC=}"
  TOKEN="$(printf '%s' "$CIPHER" | openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -salt -base64 -A -pass pass:"$MASTER" 2>/dev/null || true)"
  if [[ -z "$TOKEN" ]]; then
    echo "load-secrets: failed to decrypt SUPABASE_ACCESS_TOKEN_ENC" >&2
    return 1 2>/dev/null || exit 1
  fi
fi

if [[ "$mode" == "export" ]]; then
  printf "export SUPABASE_ACCESS_TOKEN=%q\n" "$TOKEN"
else
  export SUPABASE_ACCESS_TOKEN="$TOKEN"
fi
