"""One-off local exporter for static circuit geometry files.

Fetches circuit metadata via OpenF1's `circuit_info_url` using an honest
app User-Agent (`F1-Telemetry-App/1.0`), verifies alignment by overlaying a real
OpenF1 `/location` lap from that season, and writes layout-year-scoped JSON
files under `backend/data/circuits/` (gitignored so third-party data is not
redistributed).
"""

import argparse
from datetime import datetime, timedelta
import json
import math
import os
import sys
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote

import requests

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

import openf1_client  # noqa: E402

OUT_DIR = os.path.join(BACKEND_DIR, "data", "circuits")
APP_HEADERS = {"User-Agent": "F1-Telemetry-App/1.0", "Accept": "application/json"}


def _slugify(value: str) -> str:
    return "".join(ch.lower() if ch.isalnum() else "_" for ch in (value or "")).strip("_")


def _outline_length_meters(xs: List[float], ys: List[float]) -> float:
    """Estimate circuit centerline length in meters from 1/10 m outline coordinates."""
    if len(xs) < 2:
        return 0.0
    total_tenths = 0.0
    for i in range(1, len(xs)):
        total_tenths += math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1])
    total_tenths += math.hypot(xs[0] - xs[-1], ys[0] - ys[-1])
    return round(total_tenths / 10.0, 1)


def _verify_lap_overlay(
    session_key: int,
    outline_x: List[int],
    outline_y: List[int],
) -> Tuple[float, float, int]:
    """Overlay a real OpenF1 `/location` lap onto the exported outline and compute fit error."""
    laps = openf1_client._fetch_openf1("laps", params={"session_key": session_key})
    valid_laps = [
        lap
        for lap in laps
        if lap.get("lap_duration") is not None
        and float(lap["lap_duration"]) > 0
        and lap.get("date_start")
        and not lap.get("is_pit_out_lap")
    ]
    if not valid_laps:
        raise RuntimeError(f"No valid timed laps found in session_key={session_key} for overlay verification")

    fastest = min(valid_laps, key=lambda l: float(l["lap_duration"]))
    drv = fastest["driver_number"]
    t0 = datetime.fromisoformat(fastest["date_start"])
    t1 = t0 + timedelta(seconds=float(fastest["lap_duration"]))

    raw_query = (
        f"session_key={session_key}"
        f"&driver_number={drv}"
        f"&date>={quote(t0.isoformat())}"
        f"&date<={quote(t1.isoformat())}"
    )
    loc_pts = openf1_client._fetch_openf1("location", raw_query=raw_query, use_cache=True)
    clean_pts = [
        (float(p["x"]), float(p["y"]))
        for p in loc_pts
        if p.get("x") is not None and p.get("y") is not None and not (p["x"] == 0 and p["y"] == 0)
    ]
    if len(clean_pts) < 20:
        raise RuntimeError(f"Insufficient /location points ({len(clean_pts)}) for overlay verification")

    outline_pts = list(zip(outline_x, outline_y))
    dists_m = []
    for lx, ly in clean_pts:
        nearest_tenths = min(math.hypot(lx - ox, ly - oy) for ox, oy in outline_pts)
        dists_m.append(nearest_tenths / 10.0)

    mean_err_m = sum(dists_m) / len(dists_m)
    max_err_m = max(dists_m)
    return mean_err_m, max_err_m, len(clean_pts)


def _export_meeting(meeting: Dict[str, Any], year: int, year_from: int, year_to: int) -> str:
    circuit_url = meeting.get("circuit_info_url")
    if not circuit_url:
        raise RuntimeError(f"No circuit_info_url on OpenF1 meeting for {year} {meeting.get('meeting_name')}")

    resp = requests.get(circuit_url, headers=APP_HEADERS, timeout=15)
    if resp.status_code != 200:
        raise RuntimeError(f"Circuit info request failed with HTTP {resp.status_code}; use Solution 2 fallback")

    mv_data = resp.json()
    raw_x = mv_data.get("x") or []
    raw_y = mv_data.get("y") or []
    outline_x = [int(round(float(v))) for v in raw_x]
    outline_y = [int(round(float(v))) for v in raw_y]

    if len(outline_x) < 10 or len(outline_x) != len(outline_y):
        raise RuntimeError("Invalid outline coordinates in circuit payload")

    sessions = openf1_client._fetch_openf1("sessions", params={"meeting_key": meeting["meeting_key"]})
    sessions.sort(key=lambda s: s.get("date_start") or "")
    target_sess = next((s for s in sessions if s.get("session_name") == "Race"), None) or (
        sessions[-1] if sessions else None
    )
    if not target_sess:
        raise RuntimeError(f"No OpenF1 sessions found for {year} {meeting.get('meeting_name')}")

    mean_err_m, max_err_m, sample_count = _verify_lap_overlay(
        int(target_sess["session_key"]),
        outline_x,
        outline_y,
    )
    event_label = f"{meeting.get('location')} ({meeting.get('meeting_name')} {year})"
    print(
        f"[{event_label}] Overlay verified on {sample_count} /location points: "
        f"mean={mean_err_m:.2f} m, max={max_err_m:.2f} m"
    )
    if mean_err_m > 35.0:
        raise RuntimeError(
            f"Coordinate mismatch detected for {event_label} (mean offset {mean_err_m:.2f} m > 35 m)"
        )

    corners: List[Dict[str, Any]] = []
    for c in mv_data.get("corners", []):
        pos = c.get("trackPosition") or {}
        corners.append({
            "Number": str(c.get("number", "")),
            "Letter": str(c.get("letter", "")),
            "Distance": round(float(c.get("length", 0.0)) / 10.0, 1),
            "X": int(round(float(pos["x"]))) if pos.get("x") is not None else None,
            "Y": int(round(float(pos["y"]))) if pos.get("y") is not None else None,
            "Angle": round(float(c["angle"]), 2) if c.get("angle") is not None else None,
        })

    circuit_key = int(meeting.get("circuit_key") or mv_data.get("circuitKey") or 0)
    location = meeting.get("location") or mv_data.get("location") or meeting.get("meeting_name")
    slug = _slugify(location)

    payload = {
        "circuit_key": circuit_key,
        "slug": slug,
        "location": location,
        "country": meeting.get("country_name") or mv_data.get("countryName") or "",
        "circuit_name": mv_data.get("circuitName") or meeting.get("circuit_short_name") or location,
        "year_from": year_from,
        "year_to": year_to,
        "rotation": float(mv_data.get("rotation") or 0.0),
        "circuit_length_m": _outline_length_meters(raw_x, raw_y),
        "outline": {"X": outline_x, "Y": outline_y},
        "corners": corners,
    }

    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, f"{slug}_{circuit_key}_{year_from}-{year_to}.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f)

    print(f"  -> Saved {os.path.basename(out_path)} ({len(outline_x)} pts, {len(corners)} corners, rot={payload['rotation']})")
    return out_path


def export_circuit(year: int, event_name: str, year_from: int, year_to: int) -> str:
    meeting = openf1_client._find_meeting(year, event_name)
    if not meeting:
        raise RuntimeError(f"Meeting not found in OpenF1 for {year} {event_name}")
    return _export_meeting(meeting, year, year_from, year_to)


def export_all_circuits(start_year: int = 2023, end_year: Optional[int] = None) -> None:
    max_year = end_year or max(datetime.now().year, 2026)
    by_ck: Dict[int, List[Tuple[int, Dict[str, Any]]]] = {}

    for y in range(start_year, max_year + 1):
        meetings = [
            m
            for m in openf1_client._fetch_openf1("meetings", params={"year": y})
            if not openf1_client._is_testing_meeting(m) and not m.get("is_cancelled")
        ]
        for m in meetings:
            ck = m.get("circuit_key")
            if ck is not None:
                by_ck.setdefault(int(ck), []).append((y, m))

    print(f"Found {len(by_ck)} unique circuits across {start_year}-{max_year}.")
    success = 0
    failures: List[str] = []

    for ck, entries in sorted(by_ck.items()):
        entries.sort(key=lambda item: item[0])
        # Group consecutive years that share the same circuit_info_url layout signature (point count + corner count)
        groups: List[Tuple[int, int, int, Dict[str, Any]]] = []
        last_sig: Optional[Tuple[int, int]] = None

        for y, m in entries:
            url = m.get("circuit_info_url")
            if not url:
                continue
            try:
                r = requests.get(url, headers=APP_HEADERS, timeout=15)
                if r.status_code != 200:
                    raise RuntimeError(f"HTTP {r.status_code}")
                d = r.json()
                sig = (len(d.get("x") or []), len(d.get("corners") or []))
            except Exception as e:
                failures.append(f"ck={ck} {y} ({m.get('location')}): {e}")
                continue

            if groups and sig == last_sig:
                yf, _, _, _ = groups[-1]
                groups[-1] = (yf, y, y, m)
            else:
                groups.append((y, y, y, m))
                last_sig = sig
            time.sleep(0.15)

        for y_from, y_to, ref_year, ref_meeting in groups:
            # Extend Bahrain (Sakhir) back to 2018 for cached/legacy support if layout unchanged
            eff_from = 2018 if ck == 63 and y_from == 2023 else y_from
            eff_from = 2022 if ck == 10 and y_from == 2023 else eff_from
            try:
                _export_meeting(ref_meeting, ref_year, eff_from, y_to)
                success += 1
            except Exception as e:
                failures.append(f"ck={ck} {eff_from}-{y_to} ({ref_meeting.get('location')}): {e}")

    print(f"\nExport complete: {success} layout files exported, {len(failures)} failures.")
    for f in failures:
        print(f"  FAIL: {f}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Export and verify static F1 circuit geometry JSON.")
    parser.add_argument("--all", action="store_true", help="Export all unique circuits across 2023..current year")
    parser.add_argument("--year", type=int, help="Reference season year (2023+)")
    parser.add_argument("--event", type=str, help="Event name (e.g. 'Australian Grand Prix')")
    parser.add_argument("--year-from", type=int, help="First valid season for this layout")
    parser.add_argument("--year-to", type=int, help="Last valid season for this layout")
    args = parser.parse_args()

    if args.all:
        export_all_circuits()
    else:
        if not (args.year and args.event and args.year_from and args.year_to):
            parser.error("Provide --all OR all of --year, --event, --year-from, --year-to")
        export_circuit(args.year, args.event, args.year_from, args.year_to)
