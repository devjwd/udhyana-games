# Udhyana Games — Unified Lounge Management Platform 🎮⚡

Udhyana Games is an end-to-end gaming lounge operating system that unifies a customer web portal, an in-lounge reception desk POS, automated IoT console station pods, and a dual-database offline-first synchronization engine.

---

## Local apps

- Windows reception — open Udhyana Reception Folder/Start Reception.cmd. Keep ReceptionData beside the app.
- Android staff — install Android Staff/Udhyana-Staff.apk. The separate android/ directory contains the Capacitor project.
- Station setup — copy UDHYANA_STATION_POD/ to the station device.
- Development and builds — use Launchers/ from this checkout.

## 🏗️ System Architecture

```
                                    🌐 Cloud (Supabase / PostgreSQL)
                                                  │
                           ┌──────────────────────┴──────────────────────┐
                           ▼                                             ▼
             ┌───────────────────────────┐                 ┌───────────────────────────┐
             │   Customer Web Portal     │                 │   Lounge Reception Desk   │
             │   • Online Bookings       │                 │   • Web POS (/reception)  │
             │   • Gaming Gear Shop      │                 │   • Electron Desktop App  │
             │   • Leaderboards & Stats  │                 │   • Offline JSON DB Queue │
             │   • /stations Status View │                 │   • Thermal ESC/POS Slip  │
             └─────────────┬─────────────┘                 └─────────────┬─────────────┘
                           │                                             │
                           │              LAN Wi-Fi Heartbeat            │
                           └──────────────────────┬──────────────────────┘
                                                  ▼
                                   ┌─────────────────────────────┐
                                   │  Station Pod (ESP32 IoT)    │
                                   │  • WS2812B NeoPixel Ring    │
                                   │  • 0.96" OLED Timer         │
                                   │  • 5V Passive Audio Chime   │
                                   │  • IR TV Auto-Power Blaster │
                                   └─────────────────────────────┘
```

---

## 📁 Repository Directory Structure

| Directory / File | Description |
|---|---|
| **`src/app/`** | Next.js App Router pages: storefront, online booking (`/book`), consoles, events, admin dashboard (`/admin`), live reception POS (`/reception`), and lounge status screen (`/stations`). |
| **`src/app/api/`** | Server API endpoints: NextAuth (`/api/auth`), Station Phone Display (`/api/station-display`), live station state (`/api/stations/live`), and terminal sync (`/api/terminal`, `/api/sync`). |
| **`src/backend/`** | Core business logic: `actions.ts` (Next.js server actions), `localDb.ts` (offline filesystem sync), `schema.prisma` & `schema.sql` (database models). |
| **`src/components/`** | Reusable UI design system: navigation, layouts, modal dialogs, cards, and shopping drawers. |
| **`src/lib/`** | Prisma database client (`prisma.ts`), NextAuth configuration (`auth.ts`), and Dexie browser IndexedDB (`local-db/`). |
| **`electron/`** | Standalone Windows desktop wrapper for Reception Desk. Contains `main.js` (IPC & process lifecycle), `preload.js`, and `electron/app/` (offline UI). |
| **`local_database/`** | Development fixtures and example JSON formats. Reception data lives in the copyable app folder's `ReceptionData/` directory. |
| **`scripts/`** | Maintenance and CLI utilities: database inspection/testing, icon generation, seeding, and Android build helpers. |
| **`UDHYANA_STATION_POD/`** | Canonical station-pod setup package. Copy this folder to a USB drive for each tablet. |
| **`build/`** | Windows installer icon (`icon.ico`). |
| **`reception-config.json`**| Configuration file for the Reception Desktop app specifying target URLs and local endpoints. |
| **`Launchers/1_START_LOUNGE_SERVER.bat`** | Detects the LAN IP, prepares the pod package, and starts the lounge server. |
| **`Launchers/LAUNCH_RECEPTION.bat`** | Opens the Electron reception app in development. |
| **`Launchers/BUILD_DESKTOP_APP.bat`** | Builds `Udhyana Reception Folder/`, ready to copy to the reception PC. |

---

## 🚀 Quick Start Guide

### 1. Prerequisites
- **Node.js** v18+ or v20+
- **PostgreSQL** (e.g. Supabase, Neon, or local PostgreSQL instance)
- **Python** (optional, only required if rebuilding `.ico` icons with Pillow)

### 2. Install Dependencies
```bash
npm install
```

### 3. Environment Variables
Copy `.env.example` to `.env` and configure your database and authentication secrets:
```bash
cp .env.example .env
```
Ensure `DATABASE_URL` and `DIRECT_URL` point to your PostgreSQL database.

### 4. Database Setup
```bash
npm run db:generate   # Generate Prisma client
npm run db:push       # Push schema to database
npm run db:inspect    # Verify database counts and connection
```

### 5. Running the Application

| Target | Command | Notes |
|---|---|---|
| **Web Dev Server** | `npm run dev` | Access at `http://localhost:3000` |
| **Reception POS (Web)** | Visit `http://localhost:3000/reception` | Requires RECEPTION or ADMIN role |
| **Station TV Dashboard**| Visit `http://localhost:3000/stations` | Live full-screen lounge overview |
| **Reception Desktop App** | `npm run desktop:dev` | Opens native Electron POS window |
| **Start Lounge** | Double-click `Launchers/1_START_LOUNGE_SERVER.bat` | Starts the LAN server and prepares `UDHYANA_STATION_POD/` |
| **Launch Reception** | Double-click `Launchers/LAUNCH_RECEPTION.bat` | Opens the Electron development app |
| **Build reception folder** | Double-click `Launchers/BUILD_DESKTOP_APP.bat` | Creates `Udhyana Reception Folder/`, ready to copy to the reception PC |

---

## 🛠️ Offline Sync Architecture

Udhyana Games is engineered to be **resilient against internet drops**:

1. **Online State**: Transactions, active session timers, and food/beverage orders immediately save to PostgreSQL (Cloud Supabase).
2. **Offline Mode**: The standalone Electron Reception app continues using its local catalog, sessions, bookings, member cache, register history, and durable pending-mutation queue. In the copyable desktop folder, these are stored together in `ReceptionData/reception-data.json`. The web Reception page uses IndexedDB separately.
3. **Auto-Recovery**: When configured cloud connectivity returns, the desktop app retries pending mutations and refreshes its cached data.

Run `Launchers/BUILD_DESKTOP_APP.bat`, then copy the entire `Udhyana Reception Folder` to the reception PC and launch `Udhyana Games Reception.exe` inside it. Keep the `ReceptionData` folder beside the executable when moving or backing up the app; it contains the local database, configuration, terminal secret, and TV pairing keys. Existing AppData records are migrated to this folder on first launch. Choose a writable location on the reception PC (not `Program Files`).

---

## 📱 Phone Station Monitor (Wireless Desk Display)

Use old Android phones or tablets as dedicated station countdown timers & customer reminder monitors:
- Visit `/station/[id]` (e.g. `http://localhost:3000/station/PS5`) or `/station` on the phone's browser.
- **Always-on Screen**: Built-in Screen WakeLock API prevents the phone display from sleeping.
- **Dynamic HUD**: Smooth countdown clock, player name, 5-minute warning amber pulse, and red time's-up alert screen.
- **Synthesizer Audio Chimes**: Web Audio API generates start tones, 5-minute alerts, and session-expired alarms directly through the phone speakers without any external files.
- **Kiosk Setup**: Open in Chrome Fullscreen or install **Fully Kiosk Browser** on Android to lock the phone to the station monitor URL.

---

## 🧪 Maintenance Scripts

Run these scripts from the repository root:

- `npm run db:inspect`: Inspect record counts (consoles, games, sessions, orders, snacks)
- `npm run db:test`: Test raw PostgreSQL connection pool latency and queries
- `npm run icons:generate`: Re-render all application icons from `public/favicon.svg`
- `npm run lint`: Run ESLint checks across all TypeScript and JavaScript files

## Deployment

The recommended deployment model is:

- The lounge PC runs the Next.js application, reception/POS, pod and TV integrations, and local JSON/IndexedDB offline queue.
- Supabase/PostgreSQL remains the cloud source of truth.
- Vercel may serve public storefront and booking surfaces only; filesystem-backed terminal, TV, and pod features must run on the lounge PC.
- A single lounge-server process should own the in-memory station state. Scale-out deployments should move this state to PostgreSQL or Redis.

## Security

- Never commit `.env`, TV credentials, customer exports, APK binaries, server-IP files, or local database JSON.
- Copy `.env.example` to `.env` and provide unique `NEXTAUTH_SECRET`, `TERMINAL_SECRET`, and `POD_TOKEN` values.
- Provision TV, terminal, and pod credentials separately for each deployment.
- Report vulnerabilities according to [SECURITY.md](./SECURITY.md).
