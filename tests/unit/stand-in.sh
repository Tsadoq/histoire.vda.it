#!/usr/bin/env bash
# Plays git, GitHub, Cloudflare and the test commands, under the name of each command.
# `stand-ins.ts` says what they answer: fixed answers in variables, whatever a command can change in files.
command="${0##*/} $*"
call="$command${SITE_URL:+ @ $SITE_URL}"
printf '%s\t%s\n' "${CLOUDFLARE_API_TOKEN:+key}" "${call//$'\n'/ }" >> calls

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
  echo "$LATE" > pending
}

release_of() {
  jq --raw-output --arg id "$1" '.[] | select(.id == $id).annotations["workers/message"] | split(" ")[0]' versions.json
}

[[ "$command" != 'npx wrangler '* || -n "$CLOUDFLARE_API_TOKEN" ]] || stop 'not signed in'
[[ "$command" != 'gh '* || -n "$GH_TOKEN" ]] || stop 'not signed in'
case "$command" in
  'npx wrangler versions deploy '*) switch_to "${4%@100%}" ;;
  'npx wrangler rollback '*)
    refusals=$(< refusals)
    if [[ "$refusals" -gt 0 ]]; then
      echo $((refusals - 1)) > refusals
      stop 'HTTP 503'
    fi
    switch_to "$3"
    ;;
esac
# After the switch, because wrangler still sends settings then and can fail.
[[ "$command" == 'npx wrangler versions upload '* ]] || fail_if_asked

case "$command" in
  'uv '*) [[ -e uv-installed ]] || stop 'not installed' ;;
  'git rev-parse HEAD^{tree}') echo "$TREE" ;;
  'npx wrangler versions list'*' --json'*) jq 'sort_by(.metadata.created_on)[-10:]' versions.json ;;
  'npx wrangler deployments status'*' --json'*)
    jq --null-input --arg id "$(< online)" '{versions: [{version_id: $id, percentage: 100}]}'
    ;;
  'npx wrangler versions upload '*)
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
    if [[ $# -gt 2 ]]; then
      node "$GITHUB_STAND_IN" "${@:2}"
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
    cat "releases/$release.json"
    ;;
  'curl '*'https://histoire.vda.it'*)
    pending=$(< pending)
    shown=$(< online)
    if [[ "$pending" -gt 0 ]]; then
      shown=$(< before)
      echo $((pending - 1)) > pending
    fi
    if [[ "$command" == */data/release.json* ]]; then
      release_of "$shown" | jq --raw-input --compact-output '{release: ., places: 2365}'
    elif [[ "$command" == */it/ ]]; then
      jq --raw-output --arg id "$shown" '.[] | select(.id == $id).annotations
        | "<meta name=\"git-tree\" content=\"\(.["workers/tag"])\">"' versions.json
    fi
    ;;
  'npm run test:smoke')
    [[ "$SITE_URL" != 'https://histoire.vda.it' || "$(< pending)" -eq 0 ]] || stop 'the site still shows the version before'
    ;;
esac
