# Local Static Circuit Geometry (`backend/data/circuits/`)

Circuit JSON files in this directory are generated locally by `backend/scripts/export_circuit_geometry.py` for non-commercial replay rendering (keyed by circuit key and layout year range).

Because `api.multiviewer.app` does not grant a redistribution license for committing its curated circuit dataset to public repositories, `*.json` files here are ignored by `.gitignore`.

## Generate Circuit Files Locally

Run from the repository root:

```bash
python backend/scripts/export_circuit_geometry.py --year 2026 --event "Australian Grand Prix" --year-from 2022 --year-to 2026
python backend/scripts/export_circuit_geometry.py --year 2025 --event "Bahrain Grand Prix" --year-from 2018 --year-to 2026
python backend/scripts/export_circuit_geometry.py --year 2026 --event "Singapore Grand Prix" --year-from 2023 --year-to 2026
```

If no static file exists for a circuit/year, the backend automatically falls back to deriving the track outline from the session's fastest lap `/location` data (without corner labels or official rotation).
