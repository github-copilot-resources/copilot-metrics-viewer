#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

id="cmv-sync-test-$(date +%s)-$$"
network="$id"
db="$id-db"
web="$id-web"
auth_web="$id-auth-web"
sync_image="$id-sync"
web_image="$id-web-image"

cleanup() {
  local status=$?
  if (( status != 0 )); then
    docker logs "$db" 2>/dev/null || true
    docker logs "$web" 2>/dev/null || true
    docker logs "$auth_web" 2>/dev/null || true
  fi
  docker rm -f "$db" "$web" "$auth_web" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  docker image rm "$sync_image" "$web_image" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker build --quiet -f Dockerfile.sync -t "$sync_image" .
docker build --quiet -t "$web_image" .
docker network create --internal "$network" >/dev/null
docker run -d --name "$db" --network "$network" \
  -e POSTGRES_USER=metrics -e POSTGRES_PASSWORD=integration-only \
  -e POSTGRES_DB=metrics postgres:16-alpine >/dev/null

ready=false
for _ in {1..60}; do
  if docker exec "$db" pg_isready -U metrics -d metrics >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  echo "PostgreSQL did not become ready" >&2
  exit 1
fi

database_url="postgresql://metrics:integration-only@$db:5432/metrics"
docker run --rm --network "$network" \
  -e DATABASE_URL="$database_url" \
  -e NUXT_PUBLIC_SCOPE=organization -e NUXT_PUBLIC_GITHUB_ORG=sync-test-org \
  -e NUXT_PUBLIC_IS_DATA_MOCKED=true -e NUXT_PUBLIC_REQUIRE_AUTH=true \
  -e NUXT_GITHUB_TOKEN=integration-only -e SYNC_DAYS_BACK=1 \
  "$sync_image"

day=$(docker exec "$db" psql -U metrics -d metrics -Atc \
  "SELECT metrics_date FROM metrics WHERE scope = 'organization' AND identifier = 'sync-test-org' AND report_data IS NOT NULL")
if [[ ! "$day" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]; then
  echo "Expected exactly one saved metrics day, got: $day" >&2
  exit 1
fi

for container in "$web" "$auth_web"; do
  require_auth=false
  if [[ "$container" == "$auth_web" ]]; then require_auth=true; fi
  docker run -d --name "$container" --network "$network" \
    -e DATABASE_URL="$database_url" \
    -e NUXT_PUBLIC_SCOPE=organization -e NUXT_PUBLIC_GITHUB_ORG=sync-test-org \
    -e NUXT_PUBLIC_IS_DATA_MOCKED=false -e NUXT_PUBLIC_REQUIRE_AUTH="$require_auth" \
    -e NUXT_SESSION_PASSWORD=integration-only-session-password-123456789 \
    "$web_image" >/dev/null
done

for container in "$web" "$auth_web"; do
  docker exec "$container" node -e '
    (async () => {
      for (let i = 0; i < 60; i++) {
        try {
          if ((await fetch("http://127.0.0.1/api/health")).ok) return;
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
      throw new Error("Web container did not become ready");
    })().catch(error => { console.error(error); process.exit(1); });
  '
done

docker exec "$web" node -e '
  (async () => {
    const day = process.argv[1];
    const params = new URLSearchParams({ scope: "organization", githubOrg: "sync-test-org", since: day, until: day });
    const response = await fetch(`http://127.0.0.1/api/metrics?${params}`);
    if (!response.ok) throw new Error(`Metrics endpoint returned ${response.status}`);
    const data = await response.json();
    if (data.reportData?.length !== 1 || data.reportData[0].day !== day || data.usage?.length !== 1) {
      throw new Error("Web endpoint did not return the sync container'\''s stored metrics");
    }
    console.log(`Web app read stored metrics for ${day}`);
  })().catch(error => { console.error(error); process.exit(1); });
' "$day"

docker exec "$auth_web" node -e '
  (async () => {
    for (const [path, method] of [["overview", "GET"], ["sync", "POST"]]) {
      const response = await fetch(`http://127.0.0.1/api/admin/${path}`, {
        method, headers: { authorization: "Bearer integration-only" }
      });
      if (response.status !== 401) throw new Error(`${path}: expected 401, got ${response.status}`);
    }
    console.log("Auth-enabled admin routes reject header-only access");
  })().catch(error => { console.error(error); process.exit(1); });
'
