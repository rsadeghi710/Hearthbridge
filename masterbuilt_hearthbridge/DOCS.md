# HearthBridge — Native Home Assistant Add-on for Masterbuilt WiFi Smokers

HearthBridge runs natively inside Home Assistant OS / Supervised and connects WiFi-connected Masterbuilt smokers (Gravity Series 560/600/800/1050/XT, AutoIgnite 545, 710 WiFi Digital Electric, and Classic MES WiFi) with MQTT Auto-Discovery, Open-Meteo weather logging, stall-aware ETA learning, and CSV/JSON export.

## Installing from GitHub
1. In Home Assistant, go to **Settings → Add-ons → Add-on Store**.
2. Open the top-right menu (`⋮`) → **Repositories**.
3. Paste your GitHub repository URL and click **Add**.
4. Reload the store, install **HearthBridge Masterbuilt WiFi**, configure your Masterbuilt account email/password and weather latitude/longitude, then click **Start**.
5. Open **HearthBridge** from the Home Assistant sidebar via Ingress.

## Safety
- `safety_lock_remote_power_on` defaults to `true` so automations cannot accidentally ignite an unattended smoker.
- The stale-data watchdog notifies you if telemetry timestamps stop updating while the smoker was active.
