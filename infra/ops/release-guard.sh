#!/usr/bin/env bash
# Run from the linked Zerion directory in a serialized post-release job.
set -euo pipefail
: "${VERCEL_TOKEN:?}" "${VERCEL_PROJECT_ID:?}" "${VERCEL_ORG_ID:?}" "${CANDIDATE_ID:?}" "${PREVIOUS_ID:?}"
host=zerionx1.vercel.app
inspect_deploy() {
  curl -fsS --max-time 12 --header @- "https://api.vercel.com/v13/deployments/$1?teamId=$VERCEL_ORG_ID" <<<"Authorization: Bearer $VERCEL_TOKEN" |
    jq -er --arg project "$VERCEL_PROJECT_ID" --arg id "$2" 'select(.projectId==$project and .id==$id and .target=="production" and .readyState=="READY")|.url'
}
healthy() {
  curl -fsS --max-time 10 "https://$1/api/health/live" | jq -e '.status=="alive"' >/dev/null
}
[[ "$CANDIDATE_ID" = dpl_* && "$PREVIOUS_ID" = dpl_* && "$PREVIOUS_ID" != "$CANDIDATE_ID" ]]
inspect_deploy "$host" "$CANDIDATE_ID" >/dev/null
for delay in 0 15 30; do
  sleep "$delay"
  if healthy "$host"; then exit 0; fi
done
previous=$(inspect_deploy "$PREVIOUS_ID" "$PREVIOUS_ID")
[[ "$previous" = *.vercel.app ]] && healthy "$previous" || exit 2
inspect_deploy "$host" "$CANDIDATE_ID" >/dev/null
[[ "${ENABLE_ROLLBACK:-no}" = yes ]] || { echo 'Rollback disabled' >&2; exit 3; }
vercel rollback "$PREVIOUS_ID" --yes --token "$VERCEL_TOKEN"
