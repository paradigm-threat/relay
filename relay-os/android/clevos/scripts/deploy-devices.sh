#!/usr/bin/env bash
# Uninstall old package IDs and install clevos on every connected adb device.
#
# QuizGate care (PROFILE_D Q2/Q9): never force-stop net.clevertree.quizgate here.
# Prefer install -r + am start. If a11y was cleared on the tablet, run:
#   SERIAL=<id> /home/ari/dev/tablet/quizgate/scripts/ensure_a11y.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# Historical / sibling IDs that may still be on devices from earlier Relay/clevos trials.
# Prior clevos / Relay client IDs only — do not remove sibling CleverTree apps
# (chat.clevertree, net.clevertree.quizgate) or Flashback Repository.
OLD_PACKAGES=(
  app.clevos
  app.clevos.chat
  app.clevos.debug
  net.clevertree.clevos
  net.clevertree.clevos.chat
  net.clevertree.clevos.debug
  com.clevertree.clevos
  com.relay.pure
  com.relay.client
)

NEW_PACKAGE="${CLEVOS_PACKAGE:-net.clevertree.clevos}"
LAUNCH_ACTIVITY="${CLEVOS_ACTIVITY:-net.clevertree.clevos/.StandaloneActivity}"

RELEASE_APK="$ROOT/app/build/outputs/apk/standalone/release/clevos-standalone-release.apk"
DEBUG_APK="$ROOT/app/build/outputs/apk/standalone/debug/clevos-standalone-debug.apk"

if [[ -f "$RELEASE_APK" ]]; then
  APK="$RELEASE_APK"
elif [[ -f "$DEBUG_APK" ]]; then
  APK="$DEBUG_APK"
else
  echo "No APK found. Build first: ./gradlew :app:assembleStandaloneRelease" >&2
  exit 1
fi

echo "Using APK: $APK"
echo "Target package: $NEW_PACKAGE"

mapfile -t DEVICES < <(adb devices | awk 'NR>1 && $2=="device"{print $1}')
if [[ ${#DEVICES[@]} -eq 0 ]]; then
  echo "No adb devices in 'device' state." >&2
  adb devices -l >&2 || true
  exit 1
fi

# Also report offline / unauthorized
adb devices -l

for serial in "${DEVICES[@]}"; do
  model="$(adb -s "$serial" shell getprop ro.product.model 2>/dev/null | tr -d '\r' || echo unknown)"
  echo
  echo "=== $serial ($model) ==="

  for pkg in "${OLD_PACKAGES[@]}"; do
    if adb -s "$serial" shell pm path "$pkg" >/dev/null 2>&1; then
      echo "  uninstall $pkg"
      adb -s "$serial" uninstall "$pkg" >/dev/null 2>&1 || true
    fi
  done

  echo "  install -r $APK"
  if ! adb -s "$serial" install -r -t "$APK"; then
    echo "  FAIL install on $serial" >&2
    continue
  fi

  if adb -s "$serial" shell pm path "$NEW_PACKAGE" >/dev/null 2>&1; then
    echo "  package present: $NEW_PACKAGE"
  else
    echo "  FAIL: package missing after install" >&2
    continue
  fi

  echo "  launch $LAUNCH_ACTIVITY"
  adb -s "$serial" shell am start -n "$LAUNCH_ACTIVITY" >/dev/null 2>&1 \
    || adb -s "$serial" shell monkey -p "$NEW_PACKAGE" -c android.intent.category.LEANBACK_LAUNCHER 1 >/dev/null 2>&1 \
    || adb -s "$serial" shell monkey -p "$NEW_PACKAGE" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 \
    || echo "  warn: could not auto-launch (package still installed)"
done

echo
echo "Done."
