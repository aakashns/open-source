#!/usr/bin/env bash
# Run at the root of the production checkout. --local skips Cloudflare.
set -euo pipefail

request() {
  local host=$1 path=$2
  shift 2
  local url="https://$host$path"
  if [[ $mode == --local ]]; then
    url="http://127.0.0.1:44180$path"
    set -- -H "Host: $host" "$@"
  fi
  curl -fsS --max-time 20 "$@" "$url"
}

mode=${1:-}
check_file() {
  echo "$1$2"
  request "$1" "$2" | cmp - "$3"
}

check_file aak.sh / www/site/public/index.html
for project in collager deaddict donot llmspend mailmenu modeltrack murmur rembox screentimer writui; do
  check_file "$project.aak.sh" / "$project/site/public/index.html"
done
check_file murmur.aak.sh /privacy/ murmur/site/public/privacy/index.html
check_file donot.aak.sh /version.txt donot/site/public/version.txt
check_file donot.aak.sh /sw.js donot/site/public/sw.js
check_file donot.aak.sh /app.webmanifest donot/site/public/app.webmanifest
for path in / /version.txt /sw.js /app.js /style.css /app.webmanifest /icon-192.png /api/reminders; do
  echo "Checking no-store on donot.aak.sh$path"
  headers=$(request donot.aak.sh "$path" -D - -o /dev/null)
  grep -iq '^cache-control:.*no-store' <<<"$headers"
  if grep -iq '^cf-cache-status: hit' <<<"$headers"; then exit 1; fi
done
request donot.aak.sh /api/reminders | jq -e '.publicKey | length == 87' >/dev/null
check_file logspace.aak.sh / logspace/site/dist/index.html
for project in logspace rembox writui; do
  check_file "$project.aak.sh" /install.sh "$project/site/public/install.sh"
done

for path in / /install.sh /r/button.json /docs/components/button; do
  echo "dui.aak.sh$path"
  request dui.aak.sh "$path" | cmp - <(curl -fsS --max-time 20 "http://127.0.0.1:44200$path")
done

check_redirect() {
  local path='/install.sh?test=1' actual
  echo "$1 -> $2"
  actual=$(request "$1" "$path" -o /dev/null -w '%{http_code} %{redirect_url}')
  [[ $actual == "$3 https://$2$path" ]] || { echo "Unexpected response: $actual" >&2; exit 1; }
}

check_redirect www.aak.sh aak.sh 301
check_redirect rembox.aakashns.com rembox.aak.sh 302
for prefix in '' www.; do
  check_redirect "${prefix}logspace.app" logspace.aak.sh 302
  check_redirect "${prefix}writui.com" writui.aak.sh 302
done
