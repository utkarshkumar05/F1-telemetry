# F1 Telemetry App — Functionality & Implementation Reference

This document catalogs every user-facing feature and backend/supporting capability in the project and explains how each one is implemented. Keep this document updated whenever new features are added or existing behavior changes.

---

## 1. Architecture Overview

| Layer | Technology | Entry / Key Files |
| :--- | :--- | :--- |
| **Backend API** | Python, FastAPI, Uvicorn, FastF1 (opt-in/offline cache), OpenF1 client, Pandas, Requests | `backend/main.py`, `backend/api.py`, `backend/openf1_client.py`, `backend/circuit_geometry.py`, `backend/scripts/export_circuit_geometry.py`, `backend/run.py`, `backend/requirements.txt` |
| **Frontend UI** | React 19, TypeScript, Vite, React Router, Axios, Recharts, Tailwind CSS | `frontend/src/App.tsx`, `frontend/src/services/api.ts`, `frontend/src/pages/*`, `frontend/src/components/*`, `frontend/src/hooks/*`, `frontend/src/lib/replay.ts` |
| **Caching & Data Sources** | OpenF1 REST (`api.openf1.org/v1`, default 2023+) + local disk cache (`cache/openf1/`) + static circuit JSONs (`backend/data/circuits/*.json`) + FastF1 local cache (`cache/`, gitignored) + Jolpica/Ergast F1 API | `cache/` (gitignored), `backend/data/circuits/` (`*.json` gitignored), `https://api.openf1.org/v1/...`, `https://api.jolpi.ca/ergast/f1/...` |
| **Diagnostic Scripts** | Standalone Python FastF1 test scripts | `test_circuit_info.py`, `test_sessions.py` |

---

## 2. Backend Server, Configuration & Caching

### 2.1 FastAPI Application & CORS (`backend/main.py`, `backend/run.py`)
- **`backend/main.py`** creates the `FastAPI(title="F1 Telemetry API")` instance, enables permissive CORS (`allow_origins=["*"]`, `allow_credentials=True`, all methods/headers), mounts the API router under `/api`, and exposes `GET /` (`read_root`) returning a welcome JSON payload.
- **`backend/run.py`** prints the installed `fastf1.__version__` and starts Uvicorn on `127.0.0.1:8001`.
- **Cache Initialization (`backend/main.py`, `.gitignore`):** Sets `REPO_ROOT` from `os.path.dirname(os.path.dirname(os.path.abspath(__file__)))` and `CACHE_DIR = os.path.join(REPO_ROOT, "cache")`, creating it if missing and calling `fastf1.Cache.enable_cache(CACHE_DIR)` regardless of the working directory from which Uvicorn is launched. `.gitignore` excludes `cache/`, `backend/cache/`, `**/__pycache__/`, `*.sqlite`, `*.ff1pkl`, `frontend/node_modules/`, and `frontend/dist/` from Git.

---

## 3. Frontend Shell, Routing & Design System

### 3.1 Routing & Navigation (`frontend/src/App.tsx`, `frontend/src/components/Navbar.tsx`)
- **`App.tsx`** wraps the app in `BrowserRouter` (`Router`) with a persistent `Navbar` and four routes:
  - `/` → `Home`
  - `/telemetry` → `Telemetry` (classic 4-chart telemetry analysis)
  - `/replay` → `Replay` (2D circuit track map replay + HUD + synced charts)
  - `/history` → `History`
- **`Navbar.tsx`** renders the `F1 TELEMETRY` brand link and navigation links (`Home`, `Telemetry`, `2D Replay`, `History`).

### 3.2 Styling & Theme Tokens (`frontend/src/index.css`, `frontend/tailwind.config.js`)
- Uses Tailwind CSS (`@tailwind base/components/utilities`) with the `Geist` font imported from Google Fonts.
- Defines Material-inspired dark-mode CSS custom properties on `:root` (`--color-background: #09090b`, `--color-surface-container: #121215`, `--color-primary: #a78bfa`, `--color-error: #ef4444`, etc.) mapped to Tailwind color keys in `tailwind.config.js`.

### 3.3 Typed API Client (`frontend/src/services/api.ts`)
- Configures `API_URL = 'http://localhost:8001/api'` using `axios`.
- Exports TypeScript interfaces (`Event`, `Driver`, `TelemetryPoint`, `TelemetryData`) and methods on `api`:
  - `getSeasons`, `getEvents`, `getSessions`, `getDrivers`, `getLaps`, `getTelemetry`, `getHistoryDrivers`, `getHistoryConstructors`, `getHistoryCircuits`, `getStandings`, `getHistory`.

---

## 4. Home Page (`frontend/src/pages/Home.tsx`)
- Full-height centered landing page introducing **F1 Telemetry**.
- Provides three primary call-to-action `Link` buttons:
  - **Go to Telemetry** → navigates to `/telemetry`.
  - **2D Lap Replay** → navigates to `/replay`.
  - **View History** → navigates to `/history`.

---

## 5. Telemetry Analysis (`frontend/src/pages/Telemetry.tsx`) & 2D Lap Replay (`frontend/src/pages/Replay.tsx`)

The app provides two dedicated analysis tabs backed by the same hybrid FastF1/OpenF1 API:
- **`/telemetry` (`Telemetry.tsx`):** Classic telemetry comparison page with the 4 core charts (`Speed`, `Throttle`, `Gear`, `RPM`) aligned on a shared 10 m distance grid with corner markers.
- **`/replay` (`Replay.tsx`):** Interactive 2D circuit replay tab (map, playback controls, and per-driver HUD without charts) defaulting to **Lap 1** and supporting **Full Race / Session (All Laps)** playback as well as individual laps or Fastest Lap.

### 5.1 Data Routing & Cascading Session Selection
- **Source Routing (`_should_use_openf1_first` in `backend/api.py`):**
  - **2023+ (Default):** Routes to OpenF1 (`backend/openf1_client.py`) first so sessions load without F1TV authentication stalls. Set `USE_FASTF1=true` or pass `?source=fastf1` to opt into FastF1.
  - **2018–2022:** Uses FastF1 in offline cache mode by default (`fastf1.Cache.offline_mode(True)`), with Jolpica Ergast fallbacks for `get_events` / `get_sessions` and clear `404` messages when telemetry isn't locally cached (unless `USE_FASTF1=true` / `source=fastf1` is set).
1. **Seasons (`GET /api/seasons` → `get_seasons`):**
   - Returns `list(range(max(datetime.now().year, 2025), 2017, -1))` (e.g., `2026` back to `2018`).
2. **Events (`GET /api/events/{year}` → `get_events`):**
   - Returns `RoundNumber`, `Country`, `Location`, `OfficialEventName`, `EventDate`, and `EventName`, excluding testing and cancelled events (`is_cancelled`, `Pre-Season Testing`, `EventFormat == "testing"`).
3. **Sessions (`GET /api/sessions/{year}/{event_name}` → `get_sessions`):**
   - Returns ordered session names (`Practice 1..3`, `Qualifying`, `Sprint Qualifying`, `Sprint`, `Race`).
4. **Drivers (`GET /api/drivers/{year}/{event_name}/{session_name}` → `get_drivers`):**
   - Returns `DriverNumber`, `BroadcastName`, `Abbreviation`, `TeamName`, and `TeamColor`.
   - Rendered in `Telemetry.tsx` as toggle pill buttons (`toggleDriver`), capped at **2 drivers** at a time.
5. **Available Laps (`GET /api/laps/{year}/{event_name}/{session_name}/{driver_number}` → `get_laps`):**
   - Fetches lap numbers for `newDrivers[0]` to populate the Lap dropdown.
   - `Telemetry.tsx` defaults to `Fastest Lap (Default)` (`''`) + `Lap N`, resetting/revalidating `selectedLap` on cascade/driver changes.
   - `Replay.tsx` defaults to **Lap 1** (`1`) and also offers **`Full Race / Session (All Laps)`** (`race` → `full_race=true`) and `Fastest Lap` (`fastest`).

### 5.2 Telemetry Extraction, Location Merge & Circuit Geometry (`GET /api/telemetry`)
- Accepts optional `lap_number` and `full_race: bool = False`.
- **OpenF1 Pipeline (`backend/openf1_client.py`):**
  - Uses request throttling (`0.28s` minimum interval), `429` retry backoff, `15s` timeout, and memory + disk caching (`cache/openf1/*.json`).
  - Resolves `(year, event_name, session_name)` via `/meetings` (accent-insensitive matching) and `/sessions`.
  - Queries `/laps`, `/car_data`, `/location`, `/drivers`, and `/stints` for each requested driver.
  - Linearly interpolates `/location` `(x, y)` onto `/car_data` timestamps (filtering `(0, 0)`/NaNs and deduplicating timestamps), integrates cumulative `Distance` via trapezoidal `speed / 3.6 * dt` (scaled to `circuit_length_m` on clean single laps when within ±7%), clamps `Throttle` (`0..100`) and `Brake` (`0..100`), and passes nullable `DRS` (`null` on 2026+ sessions).
  - When `full_race=true`, fetches the session-wide `/car_data` and `/location` streams once per driver, aligns all drivers to the shared Lap 1 race start timestamp, downsamples `::2` (~2 Hz) for fast playback, and builds `LapTransitions` (`{ time, lap, compound }`) + `TotalLaps`.
- **FastF1 Pipeline (`backend/api.py`):**
  - Serializes single-lap or full-race (`laps.get_telemetry()`, downsampled `::4`) arrays (`Distance`, `Speed`, `Throttle`, `Brake`, `nGear`, `RPM`, `Time`, `X`, `Y`, `DRS`), plus metadata (`LapNumber`, `TotalLaps`, `IsFullRace`, `LapTransitions`, `LapTime`, `LapTimeSeconds`, `Compound`, `Abbreviation`, `TeamColor`, `IsPitInLap`, `IsPitOutLap`).
- **Track Geometry Hierarchy (`backend/circuit_geometry.py`, `backend/scripts/export_circuit_geometry.py`):**
  1. **Primary (Static Geometry):** Looks up `backend/data/circuits/*.json` matched authoritatively by `circuit_key` (when supplied by OpenF1) and layout year range (`year_from <= year <= year_to`), falling back to `location` / `event_name` for FastF1. Running `python backend/scripts/export_circuit_geometry.py --all` exports & overlay-verifies 24 circuits across 2023–2026 (using `User-Agent: F1-Telemetry-App/1.0`; `.json` files are gitignored so third-party geometry is not redistributed).
  2. **Fallback (Derived Fastest-Lap Outline):** When no static file exists (or FastF1 has no `circuit_info`), derives `track_outline` from the session's fastest non-pit lap `/location` (OpenF1) or `pick_fastest().get_pos_data()` (FastF1), with `circuit_rotation: 0.0` and `circuit_info: []`.
  3. **No Location Fallback:** If no `X`/`Y` data exists, `track_outline` is `null` and `TrackMap` shows a notice while telemetry charts still render.

### 5.3 2D Track Map Replay, Controls & HUD (`frontend/src/lib/replay.ts`, `useLapReplay.ts`, `TrackMap.tsx`, `PlaybackControls.tsx`, `DriverHud.tsx`)
- **`frontend/src/lib/replay.ts`:** Pure helpers for `buildAlignedChartData` (10 m uniform distance resampling), `rotatePoint` (FastF1 `[[cos, sin], [-sin, cos]]` matrix), `createTrackProjection` (aspect-preserving SVG `viewBox` + Y-flip), `sampleTelemetryAtTime` (binary search + linear interpolation for `X`, `Y`, `Speed`, `Throttle`, `Distance`; stepped discrete values for `Brake`, `nGear`, `DRS`), `getActiveLapInfo` (binary search over `LapTransitions`), `distanceToTime`, `formatLapTime` (`h:mm:ss.mmm` / `m:ss.mmm`), and `isDrsOpen`. Covered by unit tests in `frontend/tests/replay.test.ts`.
- **`useLapReplay.ts`:** `requestAnimationFrame` playback clock driving `timeRef` at 60 fps and throttling React `displayTime` state (~12 Hz). Supports `0.5×`/`1×`/`2×`/`4×`/`8×`/`16×`/`32×` speeds, loop toggle, seek, restart, and reset.
- **`TrackMap.tsx`:** Renders the SVG circuit outline, `S/F` marker, corner labels offset by `Angle`, driver trails (via $O(\log n)$ `findBracketIndex` windowing), and driver dots (`TeamColor` + code badge; dashed trail & dark stroke when teammates share colors), updating marker transforms directly via DOM refs.
- **`PlaybackControls.tsx`:** Play/pause, restart, loop toggle, speed selector (`0.5×–4×` for single laps; `1×–32×` for full races), timeline scrubber, elapsed/total time, and keyboard shortcuts (`Space` = play/pause, `←`/`→` = ±5s single lap or ±30s full race).
- **`DriverHud.tsx`:** Per-driver speed, gear/RPM, distance, throttle bar (`0–100%`), brake pressure bar (`0–100%`), optional DRS badge (hidden when `null` in 2026+), live active `Lap X / Y` & tyre `Compound` via `getActiveLapInfo`, lap/race time + delta, and pit-in/pit-out badges.

### 5.4 Telemetry Charts (`Telemetry.tsx`)
- **`Telemetry.tsx` (`/telemetry`):** Uses `buildAlignedChartData(telemetryData, analyzedDrivers, 10)` to resample selected drivers onto a shared 10 m distance grid and renders the 4 classic `LineChart` panels (`Speed`, `Throttle`, `Gear`, `RPM`) with corner `ReferenceLine` markers. (`Replay.tsx` intentionally renders only the 2D track map, playback controls, and HUD without graphical charts.)

---

## 6. Historical Records & Standings (`frontend/src/pages/History.tsx` & `backend/api.py`)

Provides season standings and filterable historical Formula 1 race results backed by the Jolpica Ergast-compatible API (`https://api.jolpi.ca/ergast/f1`).

### 6.1 Filter Options Loading
- When `filters.season` changes (default `2025`), `loadFilterOptions()` concurrently fetches:
  - Seasons (`api.getSeasons()`)
  - Season standings (`api.getStandings(filters.season)`) — used to populate the **Driver** dropdown exclusively with drivers who participated in that season
  - Constructors (`GET /api/history/constructors` → `get_history_constructors`)
  - Circuits (`GET /api/history/circuits` → `get_history_circuits`)
- Backend also provides `GET /api/history/drivers` (`get_history_drivers`), though the `History` page builds its season driver filter from standings.

### 6.2 Three Display Modes in `History.tsx`
1. **Driver Standings View** (`!driver && !constructor && !circuit`):
   - Calls `GET /api/history/standings/{year}` (`get_standings`).
   - Displays a table with `Pos`, `Driver` (name + `#permanentNumber`), `Constructor`, `Points`, and `Wins`.
2. **Constructor-Only Aggregated View** (`!!constructor && !driver`):
   - Calls `GET /api/history` (`get_history`) with `season`, `constructor`, and optional `circuit`.
   - `aggregatedConstructorData` groups individual driver race entries by `round-raceName` client-side to compute each race's `Best Finish`, combined `totalPoints`, and fastest `bestFastestLapTime` / `bestFastestLapSpeed`, plus a `Total` season points footer row.
3. **Race Results View** (when `driver` or `circuit` filter is active):
   - Calls `GET /api/history` (`get_history`), which dynamically builds the Jolpica Ergast URL path (`/season/drivers/{driver}/constructors/{constructor}/circuits/{circuit}/results.json?limit=200`).
   - Displays a per-result table with `Round`, `Date`, `Grand Prix`, `Driver`, `Constructor`, `Pos`, `Pts`, `Fastest Lap`, and `Speed (km/h)`.

---

## 7. Standalone Diagnostic Scripts
- **`test_circuit_info.py`:** Loads 2023 Bahrain Qualifying via FastF1 and prints `session.get_circuit_info().corners`.
- **`test_sessions.py`:** Queries FastF1 events for Bahrain 2023 (standard weekend) and Azerbaijan 2023 (sprint weekend) and prints `Session1` through `Session5` names.
