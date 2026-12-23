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

