#!/bin/bash
# rel runs this after it publishes a version. It gives FILE, TAG and TARGET.
set -euo pipefail

# Change these lines for your project.
app=my-app
inside=3000 # the port of the app inside Docker
case "$TARGET" in
  production) port=5810 ;;
  dev) port=5811 ;;
  qa) port=5812 ;;
  uat) port=5813 ;;
  *) echo "There is no port for $TARGET"; exit 1 ;;
esac
name="$app-$TARGET"
image="$app:${TAG//\//-}"
folder=$(mktemp -d)
trap 'rm -rf "$folder"; docker rm -f "$name-new" >/dev/null 2>&1 || true' EXIT

unzip -q "$FILE" -d "$folder"
docker build -q -t "$image" -f Dockerfile "$folder"

answers() {
  for _ in $(seq 20); do
    curl -fsS -m 2 -o /dev/null "http://localhost:$1" 2>/dev/null && return 0
    sleep 0.5
  done
  return 1
}

# The new version starts next to the old one. The old one stops only if the new one answers.
docker rm -f "$name-new" >/dev/null 2>&1 || true
docker run -d --name "$name-new" -e TAG="$TAG" -p "127.0.0.1::$inside" "$image" >/dev/null
new=$(docker port "$name-new" "$inside" 2>/dev/null | cut -d: -f2 || true)
if [ -z "$new" ] || ! answers "$new"; then
  docker logs --tail 5 "$name-new"
  echo "The new version does not answer, so the old version keeps running."
  exit 1
fi
docker rm -f "$name" >/dev/null 2>&1 || true
docker run -d --name "$name" --restart unless-stopped -e TAG="$TAG" -p "127.0.0.1:$port:$inside" "$image" >/dev/null
answers "$port"
echo "$TARGET answers on http://localhost:$port"
