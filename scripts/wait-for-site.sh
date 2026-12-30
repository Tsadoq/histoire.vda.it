#!/usr/bin/env bash
# Waits up to five minutes until https://histoire.vda.it shows the checked-out files with the dataset `RELEASE`.
# The first argument says for how many seconds every answer must show them; without it, one round of answers is enough.
unbroken=${1:-0}
tree=$(git rev-parse 'HEAD^{tree}')
shows_new() {
  # One curl for each address, so that each asks over a new connection.
  for page in it/ fr/noms-et-origines/ en/credits/; do
    [[ "$(curl --silent --show-error --max-time 10 "https://histoire.vda.it/$page")" == *"content=\"$tree\""* ]] || return
  done
  # The version before can have the same files with an older release.
  [[ "$(curl --silent --show-error --max-time 10 https://histoire.vda.it/data/release.json | jq -r .release)" == "$RELEASE" ]]
}
old=$(date +%s)
end=$((old + 300))
while now=$(date +%s) && ((now < end)); do
  if shows_new; then
    ((now - old < unbroken)) || exit 0
  else
    old=$(date +%s)
  fi
  sleep 5
done
echo '::error::https://histoire.vda.it does not show the new version.'
exit 1
