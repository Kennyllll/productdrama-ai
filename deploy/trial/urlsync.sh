#!/bin/sh
# Cloudflare 免费隧道的网址每次重启都会变：每分钟看一次，变了就写进 Hub 的 hub_settings.drama_trial.url
# Hub 的「AI 短视频（试用）」入口读这里，所以微型电脑重启后老板从 Hub 点进来照样能用
set -u
apk add --no-cache curl jq >/dev/null
API="$SUPABASE_URL/rest/v1/hub_settings?key=eq.drama_trial"
last=""
while true; do
  host=$(curl -s http://tunnel:2000/quicktunnel | jq -r '.hostname // empty' 2>/dev/null)
  if [ -n "$host" ] && [ "$host" != "$last" ]; then
    url="https://$host/?k=$PD_TRIAL_KEY"
    value=$(curl -s "$API&select=value" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" | jq -c --arg u "$url" '(.[0].value // {emails: []}) | .url = $u')
    body=$(jq -nc --argjson v "$value" --arg t "$(date -u +%Y-%m-%dT%H:%M:%SZ)" '{key: "drama_trial", value: $v, updated_by: "productdrama-trial", updated_at: $t}')
    code=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$SUPABASE_URL/rest/v1/hub_settings" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "Content-Type: application/json" -H "Prefer: resolution=merge-duplicates" -d "$body")
    echo "$(date -u +%FT%TZ) $host -> Hub $code"
    case "$code" in 2*) last="$host" ;; esac
  fi
  sleep 60
done
