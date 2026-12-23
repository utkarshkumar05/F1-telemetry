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
