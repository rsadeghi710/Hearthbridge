# HearthBridge — Masterbuilt WiFi for Home Assistant

Connect your WiFi-enabled **Masterbuilt** smokers directly into Home Assistant as native **Devices & Entities** via **Settings → Marketplace** (or HACS).

Supported families:
- **Gravity Series** (`560`, `600`, `800`, `1050`, `XT`)
- **AutoIgnite Series** (`545`)
- **710 WiFi Digital Electric Smoker**
- **Classic MES WiFi** (`130P`, `140G`, `340G`, `440G`)

<!-- ha-marketplace:exclude-start -->
## Installation (Home Assistant Marketplace)

1. Open **Settings → Marketplace**.
2. Click the menu (`⋮`) → **Add from a GitHub link**.
3. Enter `https://github.com/rsadeghi710/Hearthbridge` and click **Add**.
4. Install **HearthBridge — Masterbuilt WiFi** and restart Home Assistant.
<!-- ha-marketplace:exclude-end -->

## Adding Your Smokers as Devices

1. Go to **Settings → Devices & Services → Add Integration**.
2. Search for **HearthBridge**.
3. Choose **Masterbuilt Email Verification Code (2FA, no password)**, enter your Masterbuilt email and region (`us`, `eu`, or `au`), then enter the one-time code sent to your email.
4. HearthBridge stores the session and refresh tokens securely (no password stored) and automatically prompts for a fresh email code via Home Assistant reauthentication if a token ever expires.
5. HearthBridge automatically creates a native Home Assistant **Device** for each smoker on your account with:
   - Pit temperature, setpoint control, fan/heat duty %, WiFi RSSI, and cloud heartbeat data-age watchdog
   - Up to 4 meat probes with target setpoints, wrapped toggles, early-pull alerts, and doneness binary sensors
   - Stall-aware learned **ETA remaining** and **predicted finish time** calibrated from past cooks
   - Keyless **Open-Meteo** outdoor weather sensors (temperature, wind speed, humidity, pressure)
   - One-click **Export CSV + Weather** and **Export JSON** buttons (saved to `/config/www/hearthbridge/`)
   - Remote **power-ON safety lock** enabled by default to prevent unattended charcoal ignition

## Services
- `hearthbridge.export_history` — writes weather-joined CSV and JSON archives to `/config/www/hearthbridge/`.
- `hearthbridge.log_cook_event` — tags wrap, spritz, fuel refill, or note events for the ETA learner.
