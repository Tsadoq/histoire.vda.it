#!/usr/bin/env bash
# Plays git, GitHub, Cloudflare and the test commands, under the name of each command.
# `stand-ins.ts` says what they answer: fixed answers in variables, whatever a command can change in files.
command="${0##*/} $*"
call="$command${SITE_URL:+ @ $SITE_URL}"
# Only `sleep` moves this clock, and `date +%s` reads it. Bash's own SECONDS does not follow it.
# The files here have no lock: one request at a time.
read -r clock < clock
printf '%s\t%s\t%s\n' "$clock" "${CLOUDFLARE_API_TOKEN:+key}" "${call//$'\n'/ }" >> calls

stop() {
  echo "$command: $1" >&2
  exit "${2:-1}"
}
fail_if_asked() {
  [[ -z "$FAILS" || "$call" != *"$FAILS"* ]] || stop 'made to fail' "$EXIT_CODE"
}
switch_to() {
  jq --exit-status --arg id "$1" 'any(.[]; .id == $id)' versions.json > /dev/null || stop 'no such version'
  echo "$1" > online
  echo "$2" > message
  echo "$clock" > switched
  # Written once, because a wait asks hundreds of times.
  site_of "$1" > site-online
  site_of "$(< before)" > site-before
}
# The files and the release of a version.
site_of() {
  jq --raw-output --arg id "$1" '.[] | select(.id == $id).annotations
    | "\(.["workers/tag"]) \(.["workers/message"] | split(" ")[0])"' versions.json
}
# The files that the last checkout on this machine took, and how many commits it brought along (0 for all).
checked_out() {
  read -r files depth 2> /dev/null < checkout || stop 'nothing is checked out'
}
# What a test on the site had before it.
note_site() {
  local release='' files depth
  checked_out
  [[ ! -e public/data/release.json ]] || release=$(jq --raw-output .release public/data/release.json)
  jq --null-input --compact-output --arg test "$1" --arg online "$(< online)" --arg release "$release" \
    --arg files "$files" --arg depth "$depth" --arg before "$TREE_BEFORE" '$ARGS.named' >> on-site
}
# Whether the first entry of the file is for this address and its second has come. Takes the entry out.
is_due() {
  local second address rest
  # Nothing was switched yet, or nothing is left.
  [[ -e switched && -s "$1" ]] || return 1
  { read -r second address; read -r -d '' rest; } < "$1"
  [[ $((clock - $(< switched))) -ge "$second" && "$2" == "${address:-$2}" ]] || return 1
  printf '%s' "${rest:+$rest$'\n'}" > "$1"
}

[[ "$command" != 'npx wrangler '* || -n "$CLOUDFLARE_API_TOKEN" ]] || stop 'not signed in'
[[ "$command" != 'gh '* || -n "$GH_TOKEN" ]] || stop 'not signed in'
case "$command" in
  'npx wrangler '*) ;;
  'npm '* | 'npx '* | 'uv '*) [[ -z "$CLOUDFLARE_API_TOKEN" ]] || stop 'has the key to Cloudflare and does not need it' ;;
esac
case "$command" in
  'npm ci'*) checked_out ;;
  'npm '* | 'npx '*) [[ -e installed ]] || stop 'no packages are installed' ;;
esac
case "$command" in
  'npx wrangler versions deploy '*) switch_to "${4%@100%}" "$7" ;;
  'npx wrangler '*)
    refusals=$(< refusals)
    if [[ -e switched && "$refusals" -gt 0 ]]; then
      echo $((refusals - 1)) > refusals
      stop 'HTTP 503'
    fi
    [[ "$2" != rollback ]] || switch_to "$3" Rollback
    ;;
esac
# After the switch, because wrangler still sends settings then and can fail.
[[ "$command" == 'npx wrangler versions upload '* ]] || fail_if_asked

case "$command" in
  'sleep '*) echo $((clock + $1)) > clock ;;
  'date +%s') echo "$clock" ;;
  'date'*) stop 'not known here' ;;
  'npm ci'*) touch installed ;;
  'node scripts/inspect.ts')
    # The script itself only warns, and the run would stay green without a look.
    for name in ANTHROPIC_{FEDERATION_RULE,ORGANIZATION,SERVICE_ACCOUNT,WORKSPACE}_ID; do
      [[ "${!name}" == "the variable $name" ]] || stop "no $name"
    done
    note_site look
    ;;
  'node '*) exec "$NODE" "$@" ;;
  'uv '*)
    [[ -e uv-installed ]] || stop 'not installed'
    if [[ "$command" == 'uv run data/build.py'* ]]; then
      case "$3" in
        '')
          release=$RELEASE_IN_BUILD
          [[ ! -e data-built ]] || release=${LATER_RELEASE:-$release}
          touch data-built
          ;;
        --dataset) release=$(jq --raw-output --exit-status .metadata.version "$4") || stop 'no dataset' ;;
        *) stop 'not known here' ;;
      esac
      mkdir -p public/data
      echo "{\"release\": \"$release\"}" > public/data/release.json
    fi
    ;;
  # The browser tests compare the pages with the data beside them.
  'npm run build' | 'npm run test:component'* | 'npm run test:e2e'*)
    release=$(jq --raw-output --exit-status .release public/data/release.json) || stop 'no data'
    [[ "$command" == 'npm run build' ]] || echo "$release" >> tested-releases
    [[ "$SITE_URL" != 'https://histoire.vda.it' ]] || note_site tests
    # With an address, no build is made.
    if [[ -z "$SITE_URL" ]]; then
      mkdir -p dist
      echo "$release build $(wc -l < calls | tr -d ' ')" > dist/build
      [[ "$command" == 'npm run build' ]] || cat dist/build >> tested-builds
    fi
    ;;
  'git rev-parse HEAD^{tree}') checked_out && echo "$files" ;;
  'git rev-parse HEAD') checked_out && echo "${files:0:40}" ;;
  'git diff '*)
    checked_out
    [[ "$depth" != 1 ]] || stop 'the commit before is not here'
    cd "$REPOSITORY" && exec "$GIT" "$@"
    ;;
  'npx wrangler versions list'*' --json'*) jq 'sort_by(.metadata.created_on)[-10:]' versions.json ;;
  'npx wrangler versions view '*' --json'*) jq --exit-status --arg id "$4" '.[] | select(.id == $id)' versions.json ;;
  'npx wrangler deployments status'*' --json'*)
    jq --null-input --arg id "$(< online)" --arg message "$(< message)" \
      '{annotations: {"workers/message": $message}, versions: [{version_id: $id, percentage: 100}]}'
    ;;
  'npx wrangler versions upload '*)
    cp dist/build uploaded-build || stop 'no build'
    shift 3
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --tag) tag=$2 ;;
        --message) message=$2 ;;
        # A message without quotes ends at its first space.
        *) stop "unknown argument $1" ;;
      esac
      shift 2
    done
    jq --arg id "$UPLOADED" --arg tag "$tag" --arg message "$message" '. + [{
      id: $id,
      metadata: {created_on: "2026-12-29T09:00:00.123456Z"},
      annotations: {"workers/tag": $tag, "workers/message": $message}
    }]' versions.json > more.json && mv more.json versions.json
    echo '{"type": "wrangler-session"}' >> "$WRANGLER_OUTPUT_FILE_PATH"
    jq --null-input --compact-output --arg id "$UPLOADED" --arg url "$PREVIEW_URL" \
      '{type: "version-upload", version_id: $id} + if $url == "" then {} else {preview_url: $url} end' \
      >> "$WRANGLER_OUTPUT_FILE_PATH"
    # With its answer in the file, so that only the exit code tells.
    fail_if_asked
    ;;
  'gh api '*)
    path=${2#/}
    run=${path#"repos/$GITHUB_REPOSITORY/actions/runs/"}
    if [[ "$run" == "$GITHUB_RUN_ID/jobs?per_page=100" && ($# == 2 || $# == 4 && "$3" == --jq) ]]; then
      jq '{total_count: length, jobs: .}' machines.json | jq --raw-output "${4:-.}"
    elif [[ $# -gt 2 ]]; then
      "$NODE" "$GITHUB_STAND_IN" "${@:2}"
    elif [[ "$path" == repos/Tsadoq/aosta-valley-toponyms/releases/latest ]]; then
      echo "{\"tag_name\": \"v$NEWEST_RELEASE\"}"
    elif [[ "$run" != "$path" ]]; then
      jq --exit-status --arg run "$run" 'select(has($run)) | {conclusion: .[$run]}' runs.json || stop 'HTTP 404'
    else
      stop 'not known here'
    fi
    ;;
  'curl '*'https://github.com/Tsadoq/aosta-valley-toponyms/releases/'*)
    release=${command#*/releases/download/v}
    release=${release%/toponyms.json}
    # Without --location curl prints nothing: GitHub answers with the address of another server.
    [[ "$command" == "curl --fail --silent --show-error --location https://github.com/Tsadoq/aosta-valley-toponyms/releases/download/v$release/toponyms.json" ]] ||
      stop 'not known here'
    if [[ -e "releases/$release.json" ]]; then
      cat "releases/$release.json"
    else
      echo "{\"metadata\": {\"version\": \"$release\"}, \"places\": []}"
    fi
    ;;
  'curl '*'https://histoire.vda.it'*)
    # Two addresses in one command would share a connection, and match nothing below.
    address=${command#*https://histoire.vda.it}
    shown=online
    if is_due old-answers "$address"; then shown=before; fi
    [[ -e switched ]] || site_of "$(< online)" > site-online
    read -r files release < "site-$shown"
    page='^/(it|fr|en)/(noms-et-origines/|credits/)?$'
    if [[ "$address" == /data/release.json ]]; then
      echo "{\"release\":\"$release\",\"places\":2365}"
    elif [[ "$address" =~ $page ]]; then
      echo "<meta name=\"git-tree\" content=\"$files\">"
    else
      stop 'not known here'
    fi
    ;;
  'npm run test:smoke')
    [[ "$SITE_URL" != 'https://histoire.vda.it' ]] ||
      [[ ! -s old-answers ]] ||
      stop 'the site still shows the version before'
    ;;
esac
