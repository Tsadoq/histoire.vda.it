#!/usr/bin/env bash
# Uploads the build in `dist/` as a version of the Worker and waits until its address answers.
set -e

if [[ -z "$CLOUDFLARE_API_TOKEN" ]]; then
  echo '::error::No CLOUDFLARE_API_TOKEN. GitHub gives no secrets to a pull request from a fork or from Dependabot. README.md, "Put it online", says how to test it.'
  exit 1
fi
tree=$(git rev-parse 'HEAD^{tree}')
release=$(jq -er .release public/data/release.json)
# With the attempt of the run, go-live.ts asks GitHub later whether this version passed its tests.
npx wrangler versions upload --tag "$tree" --message "$release $GITHUB_RUN_ID/attempts/$GITHUB_RUN_ATTEMPT"
version=$(jq -er 'select(.type == "version-upload").version_id' "$WRANGLER_OUTPUT_FILE_PATH")
url=$(jq -er 'select(.type == "version-upload").preview_url' "$WRANGLER_OUTPUT_FILE_PATH") || {
  echo '::error::The uploaded version has no address. Set preview_urls to true in wrangler.jsonc, then run npx wrangler deploy once.'
  exit 1
}
# A new address can answer 404 for up to two minutes.
curl --fail --silent --show-error --output /dev/null --max-time 10 \
  --retry 30 --retry-delay 5 --retry-all-errors "$url/it/" || {
  echo '::error::The address of the uploaded version does not answer.'
  exit 1
}
printf '%s\n' "version=$version" "release=$release" "url=$url" >> "$GITHUB_OUTPUT"
