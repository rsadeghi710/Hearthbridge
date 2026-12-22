#!/usr/bin/env bash
set -euo pipefail

OPTIONS_PATH="/data/options.json"
export DATA_DIR="/data"
export EXPORT_DIR="/share/hearthbridge"
mkdir -p "${DATA_DIR}" "${EXPORT_DIR}"

if [ -n "${SUPERVISOR_TOKEN:-}" ]; then
  # Resolve built-in Mosquitto MQTT service credentials from Supervisor API
  MQTT_JSON=$(curl -sf -H "Authorization: Bearer ${SUPERVISOR_TOKEN}" \
    http://supervisor/services/mqtt || echo '{}')
  export MQTT_HOST=$(echo "${MQTT_JSON}" | jq -r '.data.host // empty')
  export MQTT_PORT=$(echo "${MQTT_JSON}" | jq -r '.data.port // 1883')
  export MQTT_USER=$(echo "${MQTT_JSON}" | jq -r '.data.username // empty')
  export MQTT_PASS=$(echo "${MQTT_JSON}" | jq -r '.data.password // empty')
fi

if [ ! -f "${OPTIONS_PATH}" ]; then
  echo "[hearthbridge] Missing /data/options.json — exiting."
  exit 1
fi

export HEARTHBRIDGE_OPTIONS="${OPTIONS_PATH}"
export HEARTHBRIDGE_PORT="$(jq -r '.ingress_port // 8099' "${OPTIONS_PATH}" 2>/dev/null || echo 8099)"

echo "[hearthbridge] Starting native Home Assistant add-on on port ${HEARTHBRIDGE_PORT}..."
exec python3 -m app.main
