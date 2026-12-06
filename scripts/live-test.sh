#!/usr/bin/env bash
# Live test of the installer against a real Cloudflare account, using a
# throwaway "podstead-test" stack. See docs/live-test.md.
#
#   DOMAIN=example.com scripts/live-test.sh run        # OAuth: login, plan, deploy
#   DOMAIN=example.com AUTH=token scripts/live-test.sh run   # same with an API token
#   DOMAIN=example.com scripts/live-test.sh cleanup    # remove everything it created

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/.podstead-live-test"
INSTALLER="$ROOT/packages/installer/dist/main.js"
CLI="$ROOT/packages/cli/dist/main.js"
ALCHEMY="$ROOT/node_modules/alchemy/bin/cli.js"
STACK="$ROOT/packages/installer/dist/deployment/alchemy.run.mjs"
REPORT="$WORK/report.txt"

AUTH="${AUTH:-oauth}"
STAGE="test"
NAME="podstead-test"
STUDIO="studio-test.${DOMAIN:-}"
MEDIA="podcasts-test.${DOMAIN:-}"

# Keep the test sign-in out of your normal Alchemy profile.
export ALCHEMY_PROFILE="${ALCHEMY_PROFILE:-podstead-live-test}"
export PODSTEAD_INSTALLATION="$WORK/installation.local.json"

RESULTS=()

bold() { printf '\n\033[1m== %s\033[0m\n' "$1"; }

record() {
  local status="$1" step="$2" detail="${3:-}"
  local color='\033[32m'
  [[ "$status" == FAIL ]] && color='\033[31m'
  [[ "$status" == SKIP ]] && color='\033[33m'
  printf "${color}%s\033[0m  %s %s\n" "$status" "$step" "$detail"
  RESULTS+=("$status  $step $detail")
}

summary() {
  bold "Summary ($AUTH)"
  mkdir -p "$WORK"
  {
    echo "Podstead live test, $(date -u +%Y-%m-%dT%H:%M:%SZ), auth=$AUTH, branch=$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)@$(git -C "$ROOT" rev-parse --short HEAD)"
    printf '%s\n' "${RESULTS[@]}"
  } | tee -a "$REPORT"
  echo
  echo "Report saved to $REPORT. Paste it into the Podstead thread."
  printf '%s\n' "${RESULTS[@]}" | grep -q '^FAIL' && exit 1
  exit 0
}

ask() {
  local reply
  read -r -p "$1 [y/N] " reply
  [[ "$reply" =~ ^[Yy] ]]
}

need_domain() {
  if [[ -z "${DOMAIN:-}" ]]; then
    echo "Set DOMAIN to a domain in your Cloudflare account, for example: DOMAIN=example.com $0 $1"
    exit 2
  fi
}

use_token() {
  if [[ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]]; then
    read -r -p "Cloudflare account ID: " CLOUDFLARE_ACCOUNT_ID
  fi
  if [[ -z "${CLOUDFLARE_API_TOKEN:-}" ]]; then
    read -r -s -p "Cloudflare API token (input hidden): " CLOUDFLARE_API_TOKEN
    echo
  fi
  export CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_TOKEN
}

public_dns() {
  curl -s -m 5 -H 'accept: application/dns-json' "https://1.1.1.1/dns-query?name=$1&type=A" |
    node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);console.log(j.Answer?.length?"resolves":"missing")}catch{console.log("unknown")}})'
}

step_preflight() {
  bold "1. Preflight"
  local version
  version="$(node -p 'process.versions.node')"
  if node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit((a===24&&b>=22)||(a===26&&b>=12)?0:1)'; then
    record PASS "node" "$version"
  else
    record FAIL "node" "$version (needs 24.22+ or 26.12+)"
    summary
  fi
  for host in "$STUDIO" "$MEDIA"; do
    if [[ "$(public_dns "$host")" == resolves ]]; then
      record FAIL "hostname free" "$host already resolves; pick another DOMAIN or remove it"
      summary
    fi
  done
  record PASS "hostnames unused" "$STUDIO, $MEDIA"
}

step_build() {
  bold "2. Build"
  if [[ "${SKIP_BUILD:-}" == 1 ]]; then
    record SKIP "build" "SKIP_BUILD=1"
    return
  fi
  if ! command -v pnpm >/dev/null; then
    record FAIL "build" "install pnpm first (corepack enable pnpm, or npm install -g pnpm)"
    summary
  fi
  local started=$SECONDS
  if (cd "$ROOT" && pnpm install --frozen-lockfile && pnpm run build) >"$WORK/build.log" 2>&1; then
    record PASS "build" "$((SECONDS - started))s"
  else
    record FAIL "build" "see $WORK/build.log"
    summary
  fi
}

step_login() {
  bold "3. Sign in to Cloudflare"
  if [[ "$AUTH" == token ]]; then
    use_token
    record SKIP "one-link login" "AUTH=token"
    return
  fi
  local saved="${ALCHEMY_HOME:-$HOME/.alchemy}/profiles/$ALCHEMY_PROFILE/cloudflare.json"
  if [[ -f "$saved" && "${FORCE_LOGIN:-}" != 1 ]]; then
    record SKIP "one-link login" "profile $ALCHEMY_PROFILE already signed in (FORCE_LOGIN=1 to test it again)"
    return
  fi
  echo "Open the link below and approve. It should be the only link you get."
  local out="$WORK/login.jsonl"
  local args=(login --json)
  [[ -n "${ACCOUNT_ID:-}" ]] && args+=(--account-id "$ACCOUNT_ID")
  node "$INSTALLER" "${args[@]}" | tee "$out" | node -e '
    let buf = "";
    process.stdin.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try {
          const e = JSON.parse(line);
          if (e.event === "authorize") console.log(`\n  ${e.url}\n\n  Code: ${e.code}\n`);
          if (e.event === "connected") console.log(`Connected: ${e.account.name} (${e.account.id}), profile ${e.profile}`);
          if (e.event === "error") console.log(`Login failed: ${e.message}`);
        } catch { console.log(line); }
      }
    });'
  local code=${PIPESTATUS[0]}
  local links
  links="$(grep -c '"event":"authorize"' "$out" || true)"
  if [[ $code -eq 0 ]] && grep -q '"event":"connected"' "$out"; then
    record PASS "one-link login" "$links link(s)"
  else
    local reason
    reason="$(grep '"event":"error"' "$out" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s.trim().split("\n").pop()).message.split("\n")[0])}catch{console.log("no error message")}})')"
    record FAIL "one-link login" "exit $code: $reason"
    summary
  fi
  [[ "$links" == 1 ]] && record PASS "single link" || record FAIL "single link" "$links links"
}

step_config() {
  bold "4. Write the test installation file"
  if [[ -z "${TEAM_DOMAIN:-}" ]]; then
    read -r -p "Zero Trust team domain (e.g. your-team.cloudflareaccess.com): " TEAM_DOMAIN
  fi
  if [[ -z "${OWNER_EMAIL:-}" ]]; then
    read -r -p "Owner email for the test studio: " OWNER_EMAIL
  fi
  cat >"$PODSTEAD_INSTALLATION" <<JSON
{
  "name": "$NAME",
  "stage": "$STAGE",
  "controlHost": "$STUDIO",
  "mediaHost": "$MEDIA",
  "teamDomain": "$TEAM_DOMAIN",
  "ownerEmail": "$OWNER_EMAIL",
  "publicBucket": "$NAME-public",
  "privateBucket": "$NAME-private",
  "createEmailIdentityProvider": false,
  "state": { "backend": "local" },
  "agentPublishing": "review",
  "feedbackMode": "off"
}
JSON
  chmod 600 "$PODSTEAD_INSTALLATION"
  if (cd "$WORK" && node "$INSTALLER" --validate --file "$PODSTEAD_INSTALLATION") >/dev/null; then
    record PASS "config" "$PODSTEAD_INSTALLATION"
  else
    record FAIL "config" "validation failed"
    summary
  fi
}

step_plan() {
  bold "5. Plan"
  local out="$WORK/plan-$AUTH.log"
  (cd "$WORK" && node "$INSTALLER" --plan --no-input --file "$PODSTEAD_INSTALLATION") 2>&1 | tee "$out"
  local code=${PIPESTATUS[0]}
  if [[ $code -eq 0 ]]; then
    record PASS "plan ($AUTH)"
  else
    record FAIL "plan ($AUTH)" "see $out"
    grep -q "No sign-in method" "$out" && record FAIL "cloudflare sign-in found" "no Cloudflare identity provider on this account"
    summary
  fi
  if grep -qiE 'fedramp|jurisdiction.*(403|denied)' "$out"; then
    record FAIL "quiet jurisdiction check" "FedRAMP/EU noise in plan output"
  else
    record PASS "quiet jurisdiction check"
  fi
}

step_deploy() {
  bold "6. Deploy"
  echo "This creates a Worker, two R2 buckets, a KV namespace and two Access apps named $NAME,"
  echo "on $STUDIO and $MEDIA. Remove them afterwards with: DOMAIN=$DOMAIN $0 cleanup"
  if ! ask "Deploy the test stack now?"; then
    record SKIP "deploy" "declined"
    summary
  fi
  local out="$WORK/deploy-$AUTH.log" started=$SECONDS
  (cd "$WORK" && node "$INSTALLER" --yes --no-input --file "$PODSTEAD_INSTALLATION") 2>&1 | tee "$out"
  local code=${PIPESTATUS[0]}
  if [[ $code -eq 0 ]] && grep -q "Ready to connect" "$out"; then
    record PASS "deploy + ready to connect" "$((SECONDS - started))s"
  else
    record FAIL "deploy + ready to connect" "exit $code, see $out"
    summary
  fi
  [[ "$(public_dns "$STUDIO")" == resolves ]] &&
    record PASS "public DNS" "$STUDIO resolves on 1.1.1.1" ||
    record FAIL "public DNS" "$STUDIO does not resolve on 1.1.1.1"
  if curl -s -m 10 -o /dev/null "https://$STUDIO/.well-known/oauth-protected-resource/mcp"; then
    record PASS "local resolver" "this Mac reaches $STUDIO right away"
  else
    record FAIL "local resolver" "this Mac cannot reach $STUDIO yet (cached miss?)"
  fi
  if grep -q '"media": "ready"' "$out"; then
    record PASS "media host ready" "installer saw $MEDIA answer"
  else
    record FAIL "media host ready" "installer reported it still activating"
  fi
  local media
  media="$(curl -s -m 10 -o /dev/null -w '%{http_code}' "https://$MEDIA/")"
  if [[ "$media" == 404 ]]; then
    record PASS "media root" "HTTP 404 (empty by design)"
  else
    record FAIL "media root" "HTTP $media (expected 404; 403 means the domain is still activating)"
  fi
}

step_sign_in() {
  bold "7. Owner sign-in"
  if ! command -v cloudflared >/dev/null; then
    record SKIP "owner sign-in" "install cloudflared (brew install cloudflared) and rerun to check it"
    return
  fi
  echo "cloudflared opens your browser for Cloudflare Access. Use a private window or sign out of"
  echo "the team domain first if you want to see the sign-in screen; an existing Access session skips it."
  echo "Expected: Cloudflare sign-in, and no email code."
  if ! cloudflared access login "https://$STUDIO/" >"$WORK/access-login.log" 2>&1; then
    record FAIL "owner sign-in" "cloudflared access login failed, see $WORK/access-login.log"
    return
  fi
  cloudflared access token -app="https://$STUDIO/" >"$WORK/access.jwt" 2>/dev/null
  chmod 600 "$WORK/access.jwt"
  if node "$CLI" connect "https://$STUDIO" --access-jwt-file "$WORK/access.jwt" --profile "$WORK/connection.json" >"$WORK/connect.log" 2>&1; then
    record PASS "owner sign-in" "Access token accepted by the capabilities API"
  else
    record FAIL "owner sign-in" "the API rejected the Access token, see $WORK/connect.log"
  fi
  if ask "Did Access offer Cloudflare sign-in (or reuse a session) without asking for an email code?"; then
    record PASS "no email code" "manual check"
  else
    record FAIL "no email code" "manual check"
  fi
}

step_cleanup() {
  bold "Cleanup"
  [[ -f "$PODSTEAD_INSTALLATION" ]] || { echo "Nothing to clean up: $PODSTEAD_INSTALLATION is missing."; exit 0; }
  [[ "$AUTH" == token ]] && use_token
  if ! ask "Delete every $NAME resource (stage $STAGE) from Cloudflare?"; then
    exit 0
  fi
  export PODSTEAD_TEARDOWN_STAGE="$STAGE"
  local out="$WORK/cleanup.log"
  {
    (cd "$WORK" && node "$INSTALLER" --yes --no-input --file "$PODSTEAD_INSTALLATION") &&
      (cd "$WORK" && node "$ALCHEMY" destroy --config "$STACK" --stage "$STAGE" --yes --no-input)
  } 2>&1 | tee "$out"
  if [[ ${PIPESTATUS[0]} -eq 0 ]]; then
    record PASS "cleanup ($AUTH)" "test stack destroyed"
    rm -rf "$WORK/.alchemy" "$WORK/.podstead"
  else
    record FAIL "cleanup ($AUTH)" "see $out; delete leftovers named $NAME in the dashboard"
  fi
  summary
}

mkdir -p "$WORK"

case "${1:-}" in
  run)
    need_domain run
    step_preflight
    step_build
    step_login
    step_config
    step_plan
    step_deploy
    step_sign_in
    summary
    ;;
  cleanup)
    need_domain cleanup
    step_cleanup
    ;;
  *)
    sed -n '2,8p' "$0"
    exit 2
    ;;
esac
