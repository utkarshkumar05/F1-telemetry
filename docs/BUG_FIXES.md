# Bug Fixes Log

This document records all bugs identified and fixed in the F1 Telemetry project, including root causes, exact code changes, and verification notes. Append new entries here whenever future fixes are made.

---

## Template for Future Entries

```markdown
## BUG-XXX: <Short Descriptive Title>
- **Date:** YYYY-MM-DD
- **Severity / Area:** <Frontend / Backend / Both> — <Page or Module>
- **Affected Files:**
  - `path/to/file`

### What the Bug Was
Describe the user-facing symptom or incorrect behavior.

### How It Occurred (Root Cause)
Explain why the existing code produced the bug.

### Changes Made to Fix It
List the exact changes applied.

### Verification
List commands/checks run after the fix.
```

---

## BUG-001: Telemetry Lap Selector `0` Coercion & Stale State Across Selections
- **Date:** 2026-12-12
- **Severity / Area:** Frontend — Telemetry Analysis (`frontend/src/pages/Telemetry.tsx`)
- **Affected Files:**
  - `frontend/src/pages/Telemetry.tsx`

### What the Bug Was
1. **Broken "Fastest Lap (Default)" re-selection:** After selecting a specific lap (e.g., Lap 10), switching the Lap dropdown back to `"Fastest Lap (Default)"` (`value=""`) caused the dropdown to visually lose its selection and sent `lap_number=0` in the `/api/telemetry` API request instead of omitting `lap_number`.
2. **Stale lap/driver state across selection changes:** Changing the Season, Event, or Session did not reset `selectedLap` (or `selectedDrivers`). Additionally, deselecting all drivers or switching the primary driver to a driver with fewer completed laps (for example, switching from a 57-lap finisher to a driver who retired on Lap 40) could leave `selectedLap` set to a lap number that did not exist in the newly loaded `availableLaps`.

### How It Occurred (Root Cause)
1. In `frontend/src/pages/Telemetry.tsx`, `selectedLap` is typed as `number | ''` (default `''`), and the default `<option>` uses `value=""`. However, the `<select>` `onChange` handler called `setSelectedLap(Number(e.target.value))` unconditionally. In JavaScript, `Number("")` evaluates to `0`, which:
   - Did not match `<option value="">` or any `<option value={l}>` (lap numbers start at `1`), breaking the controlled `<select>` display.
   - Failed the `selectedLap === '' ? undefined : Number(selectedLap)` check inside `fetchTelemetry()`, passing `lap_number=0` to the backend. (The backend masked this slightly because `if lap_number:` in `backend/api.py` treated `0` as falsy and fell back to `pick_fastest()`, while the UI remained broken.)
2. `handleSeasonChange`, `handleEventChange`, and `handleSessionChange` cleared `drivers`, `availableLaps`, `telemetryData`, and `circuitInfo`, but omitted resetting `selectedLap` and `selectedDrivers`.
3. `toggleDriver` cleared `availableLaps` when `newDrivers.length === 0` without resetting `selectedLap`, and when fetching laps for a new primary driver (`newDrivers[0]`), it never checked whether the existing `selectedLap` existed in the returned `laps` array.

### Changes Made to Fix It
In `frontend/src/pages/Telemetry.tsx`:
1. **Preserved empty string for default option:** Updated the Lap `<select>` `onChange` handler to:
   ```tsx
   onChange={(e) => setSelectedLap(e.target.value === '' ? '' : Number(e.target.value))}
   ```
2. **Reset selection state on upstream dropdown changes:** Added `setSelectedDrivers([])` and `setSelectedLap('')` to `handleSeasonChange`, `handleEventChange`, and `handleSessionChange`.
3. **Validated/reset `selectedLap` in `toggleDriver`:**
   - When `newDrivers.length === 0`, reset `setSelectedLap('')` alongside `setAvailableLaps([])`.
   - When `laps` are fetched for `newDrivers[0]`, reset `setSelectedLap('')` if `selectedLap !== '' && !laps.includes(selectedLap)`.

### Verification
- Ran `npm.cmd --prefix frontend run build` (`tsc -b && vite build`) — exited with code `0` and produced updated production bundle cleanly.

---

## BUG-002: Missing 2026 Season/Telemetry Support, Unhandled `DataNotLoadedError`, and Tracked Large Cache Files
- **Date:** 2026-12-23
- **Severity / Area:** Backend & Repository — `backend/api.py`, `backend/openf1_client.py`, `backend/main.py`, `.gitignore`
- **Affected Files:**
  - `backend/api.py`
  - `backend/openf1_client.py` (new)
  - `backend/main.py`
  - `.gitignore` (new)

### What the Bug Was
1. **No 2026 season or telemetry:** `2026` did not appear in the Season selector, and uncached 2025/2026 sessions failed to load timing/car telemetry in FastF1—either returning empty `BroadcastName`/`TeamColor` in `/api/drivers` or raising unhandled `500` errors on `/api/laps` and `/api/telemetry`.
2. **Schedule ambiguity:** FastF1's 2026 schedule included two identically named `"Pre-Season Testing"` events (`EventFormat == "testing"`), with the first reporting `RoundNumber = 1`.
3. **GitHub push failure & inconsistent cache path:** `cache/fastf1_http_cache.sqlite` (`139.03 MB`) and `.ff1pkl` files (~727 MB total) were tracked in Git without a `.gitignore`, exceeding GitHub's 100 MB per-file limit. Additionally, `backend/main.py` resolved `CACHE_DIR` from `os.getcwd()`, creating a second `backend/cache/` folder depending on launch directory.

### How It Occurred (Root Cause)
1. `get_seasons()` in `backend/api.py` hardcoded `range(2025, 2017, -1)`.
2. Formula 1 restricted unauthenticated access to `https://livetiming.formula1.com/static/...` (returning HTTP `401`), and `https://livetiming-mirror.fastf1.dev` returned `404` for uncached 2025/2026 sessions. FastF1 fell back to Ergast driver lists (with blank `BroadcastName`) and left `session.laps` unloaded, causing `DataNotLoadedError` when endpoints accessed `session.laps`.
3. The repository lacked a `.gitignore`, so `cache/`, `backend/cache/`, and `__pycache__/` were staged and committed into an unpushed local commit.

### Changes Made to Fix It
1. **Dynamic seasons & schedule filtering (`backend/api.py`):** Updated `get_seasons()` to range from `max(datetime.now().year, 2025)` down to `2018`, and filtered `EventFormat == "testing"` / `"Testing"` entries in `get_events()`.
2. **OpenF1 fallback client (`backend/openf1_client.py` & `backend/api.py`):** Added an OpenF1 REST adapter (`meetings`, `sessions`, `drivers`, `laps`, `car_data`) with bounded in-memory caching (256 entries), `429` retry, and trapezoidal `Distance` integration (`speed / 3.6 * dt`). `get_events`, `get_sessions`, `get_drivers`, `get_laps`, and `get_telemetry` use FastF1 first (preserving cached sessions and `circuit_info` corners) and automatically fall back to OpenF1 when FastF1 data is unavailable or incomplete.
3. **Resilience & timeouts (`backend/api.py`, `backend/main.py`):** Replaced deprecated `pick_driver()` with `pick_drivers()`, returned clean `404` responses when neither source has data, added `timeout=15` to Jolpica history requests, and pinned `CACHE_DIR` in `backend/main.py` to the repository root `cache/` directory.
4. **Git & cache cleanup (`.gitignore`):** Added `.gitignore` for `cache/`, `backend/cache/`, `__pycache__/`, `*.sqlite`, `*.ff1pkl`, `frontend/dist/`, and `frontend/node_modules/`, reset the unpushed commit back to `origin/main` (`eeb02e7`), and untracked cache files via `git rm -r -f --cached` without deleting local cache files on disk.

### Verification
- Probed live backend endpoints at `http://127.0.0.1:8001/api`:
  - `/seasons` → `[2026, 2025, ..., 2018]`
  - `/events/2026` → `23` events, excluding testing
  - `/sessions/2026/Australian%20Grand%20Prix` → `['Practice 1', 'Practice 2', 'Practice 3', 'Qualifying', 'Race']`
  - `/drivers/2026/Australian%20Grand%20Prix/Race` → `22` drivers with populated `BroadcastName` and `TeamColor`
  - `/laps/2026/Australian%20Grand%20Prix/Race/16` → `58` laps
  - `/telemetry?year=2026&event_name=Australian%20Grand%20Prix&session_name=Race&driver_ids=16,63` → returned `307` points for `#16` (`maxDist: 5209.86`, `LapTime: 0 days 00:01:22.579000`) and telemetry for `#63`
  - `/telemetry?year=2026&event_name=Australian%20Grand%20Prix&session_name=Race&driver_ids=16&lap_number=2` → `324` points (`LapTime: 0 days 00:01:26.212000`)
  - `/telemetry?year=2023&event_name=Bahrain%20Grand%20Prix&session_name=Race&driver_ids=16,1` → `738` points and `15` circuit corners from cached FastF1 data

---

## BUG-003: Two-Driver Telemetry Chart Distance Misalignment & FastF1 Login Stall
- **Date:** 2026-12-23
- **Severity / Area:** Frontend & Backend — `frontend/src/pages/Telemetry.tsx`, `frontend/src/lib/replay.ts`, `backend/api.py`
- **Affected Files:**
  - `frontend/src/lib/replay.ts` (new)
  - `frontend/src/pages/Telemetry.tsx`
  - `backend/api.py`

### What the Bug Was
1. **Misaligned 2-driver chart traces:** Comparing two drivers on `/telemetry` plotted Driver 2's telemetry values at Driver 1's `Distance` values by **array index** rather than track distance. Because time-sampled telemetry yields different sample counts and distances per sample (e.g., `738` vs `726` points in 2023 Bahrain Race), Driver 2's speed/throttle/gear/RPM curves drifted relative to Driver 1 and corner markers.
2. **Slow/stalled 2023+ telemetry loads:** Because FastF1 ran first by default, every uncached 2023+ request spent ~10–12 seconds attempting unauthenticated F1 LiveTiming requests (`401`/`404`) before falling back to OpenF1.
3. **Unclamped/unnormalized channels:** FastF1 occasionally reports `Throttle > 100` (e.g., `104`), and `Brake` was returned as booleans from FastF1 vs `0..100+` from OpenF1.

### How It Occurred (Root Cause)
1. `getChartData()` in `frontend/src/pages/Telemetry.tsx` mapped `baseData.Distance.map((dist, index) => ...)` and read `telemetryData[drv].Speed?.[index]` directly by index.
2. `backend/api.py` always invoked FastF1's `session.load(...)` first for all years.

### Changes Made to Fix It
1. **Common 10 m distance grid resampling (`frontend/src/lib/replay.ts` & `Telemetry.tsx`):** Added `buildAlignedChartData(telemetryData, driverIds, 10)` using binary search + linear interpolation for `Speed`, `Throttle`, and `RPM`, and nearest-sample stepping for `nGear` and `Brake`, stopping cleanly at each driver's final distance.
2. **Channel normalization (`backend/api.py`, `backend/openf1_client.py`, `frontend/src/lib/replay.ts`):** Clamped `Throttle` to `0..100` and normalized `Brake` to `0` / `1`.
3. **OpenF1 default + opt-in FastF1 (`backend/api.py`):** Switched `year >= 2023` to use OpenF1 by default (`USE_FASTF1=true` or `?source=fastf1` opts back into FastF1), and used offline FastF1 mode by default for pre-2023 cached sessions so nothing prompts or stalls for F1TV login.

### Verification
- `node --test frontend/tests/replay.test.ts` — 5/5 unit tests passed.
- `npx.cmd eslint ...` on all new/modified replay & Telemetry files — 0 errors, 0 warnings.
- `npm.cmd --prefix frontend run build` (`tsc -b && vite build`) — exited with code `0`.
- Probed live `/api/telemetry` for 2026 Australia (static geometry, `0.237s` cached response), 2026 China (derived outline fallback), and 2021 Abu Dhabi (offline cached FastF1).

---

## BUG-004: Cancelled Events & Cross-Circuit Country Matching (`2026 Bahrain/Kuala Lumpur`, `2023 Imola`)
- **Date:** 2026-12-23
- **Severity / Area:** Backend — `backend/openf1_client.py`, `backend/circuit_geometry.py`
- **Affected Files:**
  - `backend/openf1_client.py`
  - `backend/circuit_geometry.py`

### What the Bug Was
1. Cancelled races in OpenF1 (`2023 Emilia Romagna Grand Prix`, `2026 Bahrain/Sakhir`, `2026 Saudi Arabian/Jeddah`) appeared in `/api/events`, and in 2026 two distinct meetings shared the name `"Bahrain Grand Prix"` (cancelled Sakhir `ck=63` vs active Kuala Lumpur `ck=12`).
2. When `circuit_key=12` (Kuala Lumpur) had no static file, `find_static_circuit()` fell through to matching `event_name` (`"Bahrain Grand Prix"`) against `sakhir_63`'s `"country": "Bahrain"`, returning Sakhir's outline for Kuala Lumpur's track.

### How It Occurred (Root Cause)
1. `get_events()` and `_find_meeting()` in `openf1_client.py` filtered testing meetings but did not filter `m.get("is_cancelled")`.
2. `find_static_circuit()` fell back to `country`/`event_name` text matching even when an explicit `circuit_key` was supplied by OpenF1.

### Changes Made to Fix It
1. Excluded `m.get("is_cancelled")` in both `get_events()` and `_find_meeting()` in `backend/openf1_client.py`.
2. Updated `find_static_circuit()` in `backend/circuit_geometry.py` to return `None` immediately when an explicit `circuit_key` does not match any static circuit file (triggering Solution 2's derived outline fallback instead of matching a different track by country name).

### Verification
- Live `/api/telemetry` probes across 2021–2026:
  - `2026 Bahrain Grand Prix` (Kuala Lumpur `ck=12`) → `rot=0.0`, `corners=0`, `outline=370` (Solution 2 derived outline).
  - `2026 Spanish Grand Prix` (Madrid `ck=153`) → `rot=0.0`, `corners=0`, `outline=368` (Solution 2 derived outline).
  - `2025 Monaco`, `2024 Belgian GP`, `2023 British GP (Qualifying)` → full static geometries (`19`/`19`/`18` corners) + `/location`.
  - `2026 Monaco GP` → `X=0` (OpenF1 lacks `/location` for that race; UI shows graphs-only notice).
  - `2021 Abu Dhabi` → `760` pts from cached FastF1; `2019` uncached → `21` events via Jolpica fallback + clear `404` detail on `/drivers`.

---

## BUG-005: Two-Driver 2D Replay Off-Track Garage Dot & Unhandled `null` Positions
- **Date:** 2026-12-23
- **Severity / Area:** Backend & Frontend — `backend/openf1_client.py`, `frontend/src/lib/replay.ts`, `frontend/src/components/TrackMap.tsx`, `frontend/src/components/DriverHud.tsx`, `frontend/src/pages/Replay.tsx`
- **Affected Files:**
  - `backend/openf1_client.py`
  - `frontend/src/services/api.ts`
  - `frontend/src/lib/replay.ts`
  - `frontend/src/components/TrackMap.tsx`
  - `frontend/src/components/DriverHud.tsx`
  - `frontend/src/pages/Replay.tsx`

### What the Bug Was
When selecting 2 drivers in 2D Replay—particularly in Qualifying or Practice sessions (observed in `2026 Chinese Grand Prix Qualifying` with `#12/#77`, `#77/#14`, `#77/#16`) or when one driver had garage/pit gaps—one driver rendered as a stationary dot far outside the circuit outline.

### How It Occurred (Root Cause)
1. **Unfiltered paddock/garage sensor coordinates:** In OpenF1, cars parked in the garage (before their first run or between Q1/Q2/Q3 runs) report static paddock coordinates (e.g., `(-8325, -7058)` in Shanghai vs. the circuit outline `(-6736..5458, -3639..7207)`).
2. **Pre-exit window leakage:** `_build_full_race_driver_telemetry` filtered `car_data`/`location` starting from the earliest driver's `race_t_start`, capturing the second driver's parked garage coordinates before they ever exited the pit lane, and `np.interp` bridged across long garage intervals.
3. **Frontend `null` / out-of-window handling:** `TrackMap.tsx` didn't hide the marker (`opacity: 0`) when paused/scrubbing over missing `X/Y`, `buildTrailPath()` didn't break SVG paths on `null` gaps, and `sampleTelemetryAtTime()` didn't hide `IsFullRace` markers before `Time[0]` or after `Time[last]`.

### Changes Made to Fix It
1. **Circuit bounding-box & gap filtering (`backend/openf1_client.py`):**
   - Added `_outline_bbox()`, `_is_on_circuit()` (filtering points >1500 units / 150 m outside the track outline), and `_interpolate_xy()` (returning `None` across >3.5 s gaps in valid on-track `/location` data).
   - Trimmed each driver's full-session `car_data`/`location` to `[driver_first_lap_start, driver_last_lap_end]` while keeping `Time` relative to the shared `race_t_start`.
   - Filtered `get_laps()` to laps with valid `date_start` or `lap_duration > 0` and inferred `t_start` when only `lap_duration` + `next_lap.date_start` exist.
2. **Null-safe projection, trails, and HUD (`replay.ts`, `TrackMap.tsx`, `DriverHud.tsx`, `Replay.tsx`):**
   - Updated `sampleTelemetryAtTime()` to return `x: null, y: null` when `X`/`Y` contains `null` or when `IsFullRace` playback time is outside that driver's `[Time[0], Time[last]]` window.
   - Updated `TrackMap.tsx` to hide markers (`opacity: 0`) during both rAF playback and paused scrubbing when `x/y` is `null`, and break `buildTrailPath()` segments across `null` gaps.
   - Added `In Garage (Not Started)` / `In Garage` / `Finished / Retired` status badges in `DriverHud.tsx` and surfaced partial missing-driver notices in `Replay.tsx`.

### Verification
- `node --test frontend/tests/replay.test.ts` — 5/5 passed (including `null` gap and out-of-window checks).
- ESLint (`0` errors) and `npm.cmd --prefix frontend run build` (`tsc -b && vite build`) exited `0`.
- Probed live `2026 Chinese GP Qualifying` (`12,77`, `77,14`, `77,16`, `12,16`) and `2026 Australian GP Race` (`16,63`): all valid `X`/`Y` bounding boxes match the circuit outline within ~20 cm (`(-6737..5457, -3638..7209)` vs. `(-6736..5458, -3639..7207)`), and off-track garage periods cleanly emit `null`.

