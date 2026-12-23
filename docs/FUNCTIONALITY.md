# F1 Telemetry App — Functionality & Implementation Reference

This document catalogs every user-facing feature and backend/supporting capability in the project and explains how each one is implemented. Keep this document updated whenever new features are added or existing behavior changes.

---

## 1. Architecture Overview

| Layer | Technology | Entry / Key Files |
| :--- | :--- | :--- |
| **Backend API** | Python, FastAPI, Uvicorn, FastF1, Pandas, NumPy, Requests | `backend/main.py`, `backend/api.py`, `backend/openf1_client.py`, `backend/run.py`, `backend/requirements.txt` |
| **Frontend UI** | React 19, TypeScript, Vite, React Router, Axios, Recharts, Tailwind CSS | `frontend/src/App.tsx`, `frontend/src/services/api.ts`, `frontend/src/pages/*`, `frontend/src/components/Navbar.tsx` |
| **Caching & Data Sources** | FastF1 local disk cache (`cache/`, gitignored) + OpenF1 REST fallback (`api.openf1.org/v1`) + Jolpica/Ergast F1 API | `cache/` (local only, ignored in `.gitignore`), `https://api.openf1.org/v1/...`, `https://api.jolpi.ca/ergast/f1/...` |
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
- **`App.tsx`** wraps the app in `BrowserRouter` (`Router`) with a persistent `Navbar` and three routes:
  - `/` → `Home`
  - `/telemetry` → `Telemetry`
  - `/history` → `History`
- **`Navbar.tsx`** renders the `F1 TELEMETRY` brand link and navigation links (`Home`, `Telemetry`, `History`).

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
- Provides two primary call-to-action `Link` buttons:
  - **Go to Telemetry** → navigates to `/telemetry`.
  - **View History** → navigates to `/history`.

---

## 5. Telemetry Analysis (`frontend/src/pages/Telemetry.tsx` & `backend/api.py`)

Allows users to select an F1 session, pick up to 2 drivers, optionally pick a specific lap (or default to each driver's fastest lap), and visually compare telemetry traces with corner markers.

### 5.1 Cascading Session & Driver Selection
1. **Seasons (`GET /api/seasons` → `get_seasons`):**
   - Returns `list(range(max(datetime.now().year, 2025), 2017, -1))` (e.g., `2026` back to `2018`).
   - Loaded on mount via `loadSeasons()` in `Telemetry.tsx`.
2. **Events (`GET /api/events/{year}` → `get_events`):**
   - Calls `fastf1.get_event_schedule(year)`, excludes testing events (`EventFormat == "testing"` or `"Testing"` in `EventName`), and serializes `RoundNumber`, `Country`, `Location`, `OfficialEventName`, `EventDate`, and `EventName`. Falls back to `openf1_client.get_events(year)` if FastF1 fails.
   - Triggered by `handleSeasonChange`.
3. **Sessions (`GET /api/sessions/{year}/{event_name}` → `get_sessions`):**
   - Calls `fastf1.get_event(year, event_name)` and collects non-empty `Session1` through `Session5` attributes (handling both standard and sprint weekends), falling back to `openf1_client.get_sessions(year, event_name)` if unavailable.
   - Triggered by `handleEventChange`.
4. **Drivers (`GET /api/drivers/{year}/{event_name}/{session_name}` → `get_drivers`):**
   - Loads `session.load(telemetry=False, laps=True, weather=False)` via FastF1 and extracts `DriverNumber`, `BroadcastName`, `Abbreviation`, `TeamName`, and `TeamColor`.
   - When FastF1 cannot load laps or returns empty `BroadcastName` (such as uncached 2025/2026 sessions blocked by F1 LiveTiming `401`), falls back to `openf1_client.get_drivers(...)` via OpenF1 `/drivers`.
   - Rendered in `Telemetry.tsx` as toggle pill buttons (`toggleDriver`), capped at **2 drivers** at a time (shows an `alert` if a third driver is clicked).
5. **Available Laps (`GET /api/laps/{year}/{event_name}/{session_name}/{driver_number}` → `get_laps`):**
   - Tries FastF1 (`session.laps.pick_drivers(driver_number)`) and falls back to `openf1_client.get_laps(...)` via OpenF1 `/laps` on `DataNotLoadedError` or empty laps (returning HTTP `404` if neither source has laps).
   - `toggleDriver` fetches laps for the **first selected driver** (`newDrivers[0]`) to populate the Lap dropdown (`Fastest Lap (Default)` + `Lap N`).
   - State resets ensure `selectedLap` (and `selectedDrivers`) reset to `''` / `[]` when changing season/event/session, when all drivers are deselected, or when the previously chosen lap is absent from a newly selected primary driver's lap list.

### 5.2 Telemetry Extraction (`GET /api/telemetry` → `get_telemetry`, `backend/openf1_client.py`)
- Accepts `year`, `event_name`, `session_name`, `driver_ids` (comma-separated driver numbers), and optional `lap_number`.
- **Primary Path (FastF1):** Calls `session.load(telemetry=True, laps=True, weather=False)`. For each driver, selects `lap_number` or `laps.pick_fastest()` via `pick_drivers(drv)`, calls `selected_lap.get_telemetry()`, and serializes full-resolution arrays (`Distance`, `Speed`, `Throttle`, `Brake`, `nGear`, `RPM`, `Time` in seconds) plus `LapTime`. Also extracts `circuit_info` corner markers (`Number`, `Distance`, `Letter`) from `session.get_circuit_info()`.
- **Fallback Path (OpenF1 — `backend/openf1_client.py`):** For any driver not populated by FastF1 (or when FastF1 raises `DataNotLoadedError` on uncached 2025/2026 sessions), `get_telemetry()` falls back to OpenF1:
  - Matches `(year, event_name, session_name)` against `/meetings` (accent-insensitive normalization) and `/sessions` to resolve `session_key`.
  - Queries `/laps` for each driver, selects `lap_number` or the fastest timed lap (`lap_duration > 0`), and fetches `/car_data` scoped to `[date_start, date_end]`.
  - Computes cumulative `Distance` in meters via trapezoidal integration of `speed / 3.6 * dt`, normalizes `Time` in seconds from `date_start`, and emits the same JSON schema (`Distance`, `Speed`, `Throttle`, `Brake`, `nGear`, `RPM`, `Time`, `LapTime`).
  - Uses a bounded in-memory `OrderedDict` cache (256 entries) for OpenF1 metadata/laps (avoiding large disk caches), a `15s` request timeout, and automatic retry on HTTP `429`. Returns HTTP `404` if no telemetry is available from either source.

### 5.3 Telemetry Charts (`Telemetry.tsx`)
- **`getChartData()`:** Uses `selectedDrivers[0]`'s `Distance` array as the X-axis (`distance`) and maps each selected driver's `Speed`, `Throttle`, `nGear`, and `RPM` values by array index into unified point objects for Recharts.
- **`renderChart()`:** Renders 4 responsive `LineChart` cards (`h-[300px]`):
  1. **Speed Comparison** (`Speed`, `km/h`)
  2. **Throttle Comparison** (`Throttle`, `%`)
  3. **Gear Comparison** (`nGear`, `Gear`)
  4. **RPM Comparison** (`RPM`, `RPM`)
- Overlays vertical dashed `ReferenceLine` markers at each corner's `Distance` labeled `T{corner.Number}` using `circuitInfo`.
- Colors the first driver red (`#ef4444`) and second driver blue (`#3b82f6`).
- Note: `Brake`, `Time`, and `LapTime` are returned by the backend and typed on `TelemetryData`, but are not currently rendered in the UI.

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
