#!/usr/bin/env bash
# Runs the Maestro smoke flows (.maestro/flows) on the booted simulator or the
# connected phone, against the development build on Metro and the local server.
# Needs Maestro (brew install mobile-dev-inc/tap/maestro) and Metro running.
#
#   npm run smoke                      every flow
#   npm run smoke -- .maestro/flows/04-consultations.yaml
#
# The fan account is the seeded test user (database/seeders/FanUserSeeder.php).
set -euo pipefail
cd "$(dirname "$0")/.."

export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home}"
export PATH="$JAVA_HOME/bin:$PATH"

metro="${METRO_URL:-http://192.168.8.16:8081}"
link="nalar://expo-development-client/?url=$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$metro")"

# The booted iPhone simulator, unless SMOKE_DEVICE names another device
# (an adb id for an Android phone). Without this Maestro takes whichever it
# finds first, which can be the phone you are using.
device="${SMOKE_DEVICE:-$(xcrun simctl list devices booted 2>/dev/null | grep -oE '[0-9A-F]{8}-[0-9A-F-]{27}' | head -1)}"
if [ -z "$device" ]; then
  echo "No booted simulator found. Boot one, or set SMOKE_DEVICE." >&2
  exit 1
fi

flows=("$@")
[ ${#flows[@]} -eq 0 ] && flows=(.maestro/flows)

maestro --device "$device" test \
  -e DEV_LINK="$link" \
  -e FAN_EMAIL="${FAN_EMAIL:-fan@example.com}" \
  -e FAN_PASSWORD="${FAN_PASSWORD:-password}" \
  "${flows[@]}"
