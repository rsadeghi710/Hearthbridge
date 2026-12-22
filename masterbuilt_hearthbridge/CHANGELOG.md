# Changelog

## 1.4.0
- Added native Home Assistant repository structure (`repository.yaml`, `build.yaml`, `config.yaml`, `Dockerfile`, `run.sh`).
- Added built-in Ingress web dashboard served at `/` with CSV and JSON export links.
- Added unified Masterbuilt client, Open-Meteo weather logger, SQLite history DB, MQTT Auto-Discovery, and stale-data watchdog alerts.
- Removed `awscrt` CMake dependency for reliable multi-arch Alpine builds on `aarch64`, `amd64`, `armv7`, and `armhf`.
