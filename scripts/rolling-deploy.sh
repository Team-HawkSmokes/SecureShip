#!/usr/bin/env bash
# Rolling update with automatic rollback (guide scenario 4.2).
# Runs on the VM, called by deploy.yml. Can also be run by hand:
#
#   REGISTRY=ghcr.io/your-org ./scripts/rolling-deploy.sh <commit-sha>
#
# Order: pull new images -> update frontend + auth -> event-2 -> wait healthy
#        -> event-1 -> wait healthy. Nginx keeps sending traffic to whichever
#        event replica is up, so users see no downtime.
# If a service fails its health check, everything goes back to the last good tag.
# Deploys and rollbacks are marked on the Grafana graphs (grafana-annotate.sh);
# set DEPLOY_NOTE (e.g. the commit message) to add it to the marker.

set -Eeuo pipefail   # -E: the rollback trap also fires inside functions

NEW_TAG="${1:?usage: rolling-deploy.sh <image-tag>}"
cd "$(dirname "$0")/.."

STATE_FILE=".deployed_tag"
PREV_TAG="$(cat "$STATE_FILE" 2>/dev/null || echo "")"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-60}"   # FR-CICD-09: roll back if not healthy within 60 s

export IMAGE_TAG="$NEW_TAG"
export REGISTRY="${REGISTRY:?set REGISTRY, e.g. ghcr.io/your-org}"

log() { echo "[$(date +%H:%M:%S)] $*"; }

wait_healthy() {
  local svc="$1" waited=0 cid status
  cid="$(docker compose ps -q "$svc")"
  while (( waited < HEALTH_TIMEOUT )); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "$cid" 2>/dev/null || echo missing)"
    if [[ "$status" == "healthy" ]]; then log "$svc is healthy (${waited}s)"; return 0; fi
    sleep 2; waited=$((waited + 2))
  done
  log "$svc did NOT become healthy within ${HEALTH_TIMEOUT}s (last status: $status)"
  return 1
}

update() {
  local svc="$1"
  log "updating $svc -> $IMAGE_TAG"
  docker compose up -d --no-deps --no-build "$svc"
  wait_healthy "$svc"
  # Make nginx pick up the new container's IP straight away.
  docker compose exec -T nginx nginx -s reload >/dev/null 2>&1 || true
}

rollback() {
  trap - ERR   # don't re-enter if a rollback step fails
  if [[ -z "$PREV_TAG" ]]; then
    log "no previous tag recorded, cannot roll back automatically"; exit 1
  fi
  log "ROLLING BACK to $PREV_TAG"
  export IMAGE_TAG="$PREV_TAG"
  for svc in event-2 event-1 auth frontend; do
    docker compose up -d --no-deps --no-build "$svc"
  done
  docker compose exec -T nginx nginx -s reload >/dev/null 2>&1 || true
  ./scripts/grafana-annotate.sh rollback "Rolled back to ${PREV_TAG:0:7}: ${NEW_TAG:0:7} was not healthy within ${HEALTH_TIMEOUT}s" || true
  exit 1
}

START=$(date +%s)
log "deploying $NEW_TAG (previous: ${PREV_TAG:-none})"

docker compose pull --quiet frontend auth event-1 event-2

# Everything that is not an app service (data, monitoring, gateway, certs,
# log exporter...), read from the compose file so new services are never
# forgotten. Only (re)created if their config changed.
mapfile -t INFRA < <(docker compose config --services | grep -vxF -e frontend -e auth -e event-1 -e event-2)
docker compose up -d --no-build "${INFRA[@]}"

trap rollback ERR
update frontend
update auth
update event-2   # event-1 keeps serving meanwhile
update event-1   # event-2 (new version) serves meanwhile
trap - ERR

echo "$NEW_TAG" > "$STATE_FILE"
docker image prune -f >/dev/null || true
ELAPSED=$(( $(date +%s) - START ))
log "deploy of $NEW_TAG finished in ${ELAPSED}s"
./scripts/grafana-annotate.sh deploy "Deployed ${NEW_TAG:0:7} in ${ELAPSED}s${DEPLOY_NOTE:+: $DEPLOY_NOTE}" || true
