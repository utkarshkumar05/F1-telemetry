from collections import OrderedDict
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
import threading
import time
from typing import Any, Dict, List, Optional, Tuple
import unicodedata
from urllib.parse import quote

import numpy as np
import requests

import circuit_geometry

OPENF1_BASE_URL = "https://api.openf1.org/v1"
REQUEST_TIMEOUT = 15
_MIN_REQUEST_INTERVAL = 0.28
_MAX_MEM_CACHE_ENTRIES = 256

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DISK_CACHE_DIR = os.path.join(REPO_ROOT, "cache", "openf1")

_http = requests.Session()
_http.headers.update({"User-Agent": "F1-Telemetry-App/1.0", "Accept": "application/json"})

_rate_lock = threading.Lock()
_last_request_ts = 0.0
_mem_cache: "OrderedDict[str, Any]" = OrderedDict()


def _normalize_name(value: str) -> str:
    """Strip diacritics and normalize whitespace/casing for event matching."""
    decomposed = unicodedata.normalize("NFKD", value or "")
    ascii_text = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(ascii_text.casefold().split())


def _throttle() -> None:
    global _last_request_ts
    with _rate_lock:
        now = time.monotonic()
        wait = _MIN_REQUEST_INTERVAL - (now - _last_request_ts)
        if wait > 0:
            time.sleep(wait)
        _last_request_ts = time.monotonic()


def _disk_cache_path(endpoint: str, cache_key: str) -> str:
    digest = hashlib.sha1(cache_key.encode("utf-8")).hexdigest()[:20]
    safe_ep = endpoint.strip("/").replace("/", "_")
    return os.path.join(DISK_CACHE_DIR, f"{safe_ep}_{digest}.json")


def _read_cache(endpoint: str, cache_key: str, max_age_seconds: Optional[int] = None) -> Optional[Any]:
    if cache_key in _mem_cache:
        _mem_cache.move_to_end(cache_key)
        entry = _mem_cache[cache_key]
        if max_age_seconds is None or (time.time() - entry["ts"]) <= max_age_seconds:
            return entry["data"]

    path = _disk_cache_path(endpoint, cache_key)
    if os.path.isfile(path):
        try:
            if max_age_seconds is not None and (time.time() - os.path.getmtime(path)) > max_age_seconds:
                return None
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            _mem_cache[cache_key] = {"ts": time.time(), "data": data}
            _mem_cache.move_to_end(cache_key)
            return data
        except Exception:
            return None
    return None


def _write_cache(endpoint: str, cache_key: str, data: Any, persist_disk: bool = True) -> None:
    _mem_cache[cache_key] = {"ts": time.time(), "data": data}
    _mem_cache.move_to_end(cache_key)
    while len(_mem_cache) > _MAX_MEM_CACHE_ENTRIES:
        _mem_cache.popitem(last=False)

    if persist_disk:
        try:
            os.makedirs(DISK_CACHE_DIR, exist_ok=True)
            path = _disk_cache_path(endpoint, cache_key)
            with open(path, "w", encoding="utf-8") as f:
                json.dump(data, f)
        except Exception as e:
            print(f"OpenF1 disk cache write warning: {e}")


def _fetch_openf1(
    endpoint: str,
    params: Optional[Dict[str, Any]] = None,
    raw_query: Optional[str] = None,
    use_cache: bool = True,
    max_age_seconds: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """Query OpenF1 with request throttling, 429 retry, and memory+disk caching."""
    url = f"{OPENF1_BASE_URL}/{endpoint.lstrip('/')}"
    if raw_query:
        url = f"{url}?{raw_query}"
        cache_key = url
    else:
        sorted_items = tuple(sorted((params or {}).items()))
        cache_key = f"{url}?{sorted_items}"

    if use_cache:
        cached = _read_cache(endpoint, cache_key, max_age_seconds=max_age_seconds)
        if cached is not None:
            return cached

    for attempt in range(3):
        _throttle()
        resp = _http.get(url, params=None if raw_query else params, timeout=REQUEST_TIMEOUT)
        if resp.status_code == 429 and attempt < 2:
            time.sleep(0.8 * (attempt + 1))
            continue
        if resp.status_code == 404:
            return []
        resp.raise_for_status()
        data = resp.json()
        if not isinstance(data, list):
            return []
        if use_cache and data:
            _write_cache(endpoint, cache_key, data, persist_disk=True)
        return data

    return []


def _is_testing_meeting(meeting: Dict[str, Any]) -> bool:
    name = (meeting.get("meeting_name") or "").lower()
    official = (meeting.get("meeting_official_name") or "").lower()
    return "testing" in name or "pre-season" in official


def get_events(year: int) -> List[Dict[str, Any]]:
    """Fetch championship events for a season from OpenF1, excluding testing and cancelled events."""
    current_year = datetime.now(timezone.utc).year
    ttl = 3600 if year >= current_year else None
    meetings = _fetch_openf1("meetings", params={"year": year}, max_age_seconds=ttl)
    race_meetings = [m for m in meetings if not _is_testing_meeting(m) and not m.get("is_cancelled")]
    race_meetings.sort(key=lambda m: m.get("date_start") or "")

    events: List[Dict[str, Any]] = []
    for idx, meeting in enumerate(race_meetings, start=1):
        date_str = (meeting.get("date_end") or meeting.get("date_start") or "")[:10]
        events.append({
            "RoundNumber": idx,
            "Country": meeting.get("country_name") or "",
            "Location": meeting.get("location") or "",
            "OfficialEventName": meeting.get("meeting_official_name") or meeting.get("meeting_name") or "",
            "EventDate": date_str,
            "EventName": meeting.get("meeting_name") or "",
        })
    return events


def _find_meeting(year: int, event_name: str) -> Optional[Dict[str, Any]]:
    current_year = datetime.now(timezone.utc).year
    ttl = 3600 if year >= current_year else None
    raw_meetings = _fetch_openf1("meetings", params={"year": year}, max_age_seconds=ttl)
    meetings = [m for m in raw_meetings if not _is_testing_meeting(m) and not m.get("is_cancelled")]
    target = _normalize_name(event_name)
    if not target:
        return None

    for meeting in meetings:
        if _normalize_name(meeting.get("meeting_name", "")) == target:
            return meeting

    for meeting in meetings:
        candidates = (
            meeting.get("meeting_name", ""),
            meeting.get("meeting_official_name", ""),
            meeting.get("location", ""),
            meeting.get("country_name", ""),
        )
        if any(target in _normalize_name(c) or _normalize_name(c) in target for c in candidates if c):
            return meeting

    return None


def get_sessions(year: int, event_name: str) -> List[str]:
    """Return ordered session names for an event from OpenF1."""
    meeting = _find_meeting(year, event_name)
    if not meeting:
        return []
    sessions = _fetch_openf1("sessions", params={"meeting_key": meeting["meeting_key"]})
    sessions.sort(key=lambda s: s.get("date_start") or "")
    return [s["session_name"] for s in sessions if s.get("session_name")]


def _find_session(year: int, event_name: str, session_name: str) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
    meeting = _find_meeting(year, event_name)
    if not meeting:
        return None, None
    sessions = _fetch_openf1("sessions", params={"meeting_key": meeting["meeting_key"]})
    target = _normalize_name(session_name)

    for sess in sessions:
        if _normalize_name(sess.get("session_name", "")) == target:
            return meeting, sess

    for sess in sessions:
        if target in _normalize_name(sess.get("session_name", "")):
            return meeting, sess

    return meeting, None


def get_drivers(year: int, event_name: str, session_name: str) -> List[Dict[str, Any]]:
    """Fetch driver metadata for a session from OpenF1."""
    _, sess = _find_session(year, event_name, session_name)
    if not sess:
        return []

    raw_drivers = _fetch_openf1("drivers", params={"session_key": int(sess["session_key"])})
    seen = set()
    drivers: List[Dict[str, Any]] = []
    for drv in raw_drivers:
        num = drv.get("driver_number")
        if num is None:
            continue
        num_str = str(num)
        if num_str in seen:
            continue
        seen.add(num_str)
        drivers.append({
            "DriverNumber": num_str,
            "BroadcastName": drv.get("broadcast_name") or drv.get("full_name") or num_str,
            "Abbreviation": drv.get("name_acronym") or num_str,
            "TeamName": drv.get("team_name") or "",
            "TeamColor": drv.get("team_colour") or "",
        })

    drivers.sort(key=lambda d: int(d["DriverNumber"]) if d["DriverNumber"].isdigit() else 999)
    return drivers


def get_laps(year: int, event_name: str, session_name: str, driver_number: str) -> List[int]:
    """Fetch recorded lap numbers with valid start/timing info for a driver from OpenF1."""
    _, sess = _find_session(year, event_name, session_name)
    if not sess:
        return []

    raw_laps = _fetch_openf1(
        "laps",
        params={"session_key": int(sess["session_key"]), "driver_number": driver_number},
    )
    return sorted({
        int(lap["lap_number"])
        for lap in raw_laps
        if lap.get("lap_number") is not None and (lap.get("date_start") or (lap.get("lap_duration") or 0) > 0)
    })


def _format_lap_time(duration_seconds: Optional[float]) -> str:
    if duration_seconds is None or duration_seconds <= 0:
        return "NaT"
    td = timedelta(seconds=float(duration_seconds))
    total_seconds = int(td.total_seconds())
    hours, rem = divmod(total_seconds, 3600)
    minutes, seconds = divmod(rem, 60)
    return f"0 days {hours:02d}:{minutes:02d}:{seconds:02d}.{td.microseconds:06d}"


def _outline_bbox(outline: Optional[Dict[str, List[int]]], pad: float = 1500.0) -> Optional[Tuple[float, float, float, float]]:
    if not outline:
        return None
    xs = outline.get("X") or []
    ys = outline.get("Y") or []
    if len(xs) < 2 or len(ys) < 2:
        return None
    return (min(xs) - pad, max(xs) + pad, min(ys) - pad, max(ys) + pad)


def _is_on_circuit(x: float, y: float, bbox: Optional[Tuple[float, float, float, float]]) -> bool:
    if not (np.isfinite(x) and np.isfinite(y)):
        return False
    if x == 0.0 and y == 0.0:
        return False
    if bbox is not None:
        min_x, max_x, min_y, max_y = bbox
        if x < min_x or x > max_x or y < min_y or y > max_y:
            return False
    return True


def _interpolate_xy(
    car_timestamps: List[float],
    loc_pts: List[Dict[str, float]],
    max_gap_seconds: float = 3.5,
) -> Tuple[Optional[List[Optional[int]]], Optional[List[Optional[int]]]]:
    """Linearly interpolate on-track X/Y onto car_data timestamps, returning None across garage/missing gaps."""
    if len(loc_pts) < 2:
        return None, None

    loc_ts = np.array([p["ts"] for p in loc_pts], dtype=float)
    loc_xs = np.array([p["x"] for p in loc_pts], dtype=float)
    loc_ys = np.array([p["y"] for p in loc_pts], dtype=float)

    interp_x = np.interp(car_timestamps, loc_ts, loc_xs)
    interp_y = np.interp(car_timestamps, loc_ts, loc_ys)

    out_x: List[Optional[int]] = []
    out_y: List[Optional[int]] = []
    n_loc = len(loc_ts)

    for idx, ts in enumerate(car_timestamps):
        if ts < loc_ts[0] - 1.5 or ts > loc_ts[-1] + 1.5:
            out_x.append(None)
            out_y.append(None)
            continue

        pos = int(np.searchsorted(loc_ts, ts))
        nearest_dist = min(
            abs(ts - loc_ts[pos]) if pos < n_loc else float("inf"),
            abs(ts - loc_ts[pos - 1]) if pos > 0 else float("inf"),
        )
        if nearest_dist > max_gap_seconds:
            out_x.append(None)
            out_y.append(None)
        else:
            out_x.append(int(round(float(interp_x[idx]))))
            out_y.append(int(round(float(interp_y[idx]))))

    if not any(v is not None for v in out_x):
        return None, None
    return out_x, out_y


def _fetch_location_window(
    session_key: int,
    driver_number: str,
    t_start: datetime,
    t_end: datetime,
    track_bbox: Optional[Tuple[float, float, float, float]] = None,
) -> List[Dict[str, float]]:
    pad_start = t_start - timedelta(seconds=1)
    pad_end = t_end + timedelta(seconds=1)
    raw_query = (
        f"session_key={session_key}"
        f"&driver_number={driver_number}"
        f"&date>={quote(pad_start.isoformat())}"
        f"&date<={quote(pad_end.isoformat())}"
    )
    pts = _fetch_openf1("location", raw_query=raw_query, use_cache=True)
    cleaned: List[Dict[str, float]] = []
    seen_ts = set()
    for pt in sorted(pts, key=lambda p: p.get("date") or ""):
        dt_str = pt.get("date")
        x = pt.get("x")
        y = pt.get("y")
        if not dt_str or x is None or y is None:
            continue
        xf, yf = float(x), float(y)
        if not _is_on_circuit(xf, yf, track_bbox):
            continue
        if dt_str in seen_ts:
            continue
        seen_ts.add(dt_str)
        cleaned.append({
            "ts": datetime.fromisoformat(dt_str).timestamp(),
            "x": xf,
            "y": yf,
        })
    return cleaned


def _lookup_compound(session_key: int, driver_number: str, lap_num: int) -> Optional[str]:
    try:
        stints = _fetch_openf1("stints", params={"session_key": session_key, "driver_number": driver_number})
        for stint in stints:
            start = stint.get("lap_start")
            end = stint.get("lap_end")
            if start is not None and end is not None and int(start) <= lap_num <= int(end):
                return stint.get("compound")
    except Exception:
        pass
    return None


def _build_lap_telemetry(
    session_key: int,
    driver_number: str,
    selected_lap: Dict[str, Any],
    next_lap: Optional[Dict[str, Any]],
    driver_meta: Optional[Dict[str, Any]],
    circuit_length_m: Optional[float] = None,
    track_bbox: Optional[Tuple[float, float, float, float]] = None,
) -> Optional[Dict[str, Any]]:
    date_start_str = selected_lap.get("date_start")
    duration = selected_lap.get("lap_duration")

    if date_start_str:
        t_start = datetime.fromisoformat(date_start_str)
        if duration is not None and float(duration) > 0:
            t_end = t_start + timedelta(seconds=float(duration))
        elif next_lap and next_lap.get("date_start"):
            t_end = datetime.fromisoformat(next_lap["date_start"])
        else:
            return None
    elif duration is not None and float(duration) > 0 and next_lap and next_lap.get("date_start"):
        t_end = datetime.fromisoformat(next_lap["date_start"])
        t_start = t_end - timedelta(seconds=float(duration))
    else:
        return None

    raw_query = (
        f"session_key={session_key}"
        f"&driver_number={driver_number}"
        f"&date>={quote(t_start.isoformat())}"
        f"&date<={quote(t_end.isoformat())}"
    )
    points = _fetch_openf1("car_data", raw_query=raw_query, use_cache=True)
    if not points:
        return None

    # Deduplicate and sort car_data by timestamp
    clean_car: List[Tuple[datetime, Dict[str, Any]]] = []
    seen_car_ts = set()
    for pt in sorted(points, key=lambda p: p.get("date") or ""):
        dt_str = pt.get("date")
        if not dt_str or dt_str in seen_car_ts:
            continue
        seen_car_ts.add(dt_str)
        clean_car.append((datetime.fromisoformat(dt_str), pt))

    if not clean_car:
        return None

    loc_pts = _fetch_location_window(session_key, driver_number, t_start, t_end, track_bbox=track_bbox)
    car_timestamps = [dt.timestamp() for dt, _ in clean_car]
    interp_x, interp_y = _interpolate_xy(car_timestamps, loc_pts)

    distances: List[float] = []
    speeds: List[float] = []
    throttles: List[float] = []
    brakes: List[int] = []
    gears: List[int] = []
    rpms: List[int] = []
    times: List[float] = []
    xs: List[Optional[int]] = []
    ys: List[Optional[int]] = []
    drs_vals: List[Optional[int]] = []

    prev_dt: Optional[datetime] = None
    prev_speed_ms = 0.0
    cum_distance = 0.0

    for idx, (dt, pt) in enumerate(clean_car):
        rel_time = max(0.0, (dt - t_start).total_seconds())
        speed_kmh = float(pt.get("speed") or 0.0)
        speed_ms = speed_kmh / 3.6

        if prev_dt is None:
            cum_distance = speed_ms * rel_time
        else:
            delta_t = max(0.0, (dt - prev_dt).total_seconds())
            cum_distance += 0.5 * (prev_speed_ms + speed_ms) * delta_t

        prev_dt = dt
        prev_speed_ms = speed_ms

        raw_throttle = float(pt.get("throttle") or 0.0)
        clamped_throttle = min(100.0, max(0.0, raw_throttle))
        raw_brake = float(pt.get("brake") or 0.0)
        clamped_brake = int(round(min(100.0, max(0.0, raw_brake))))
        raw_drs = pt.get("drs")

        distances.append(round(cum_distance, 1))
        speeds.append(round(speed_kmh, 1))
        throttles.append(round(clamped_throttle, 1))
        brakes.append(clamped_brake)
        gears.append(int(pt.get("n_gear") or 0))
        rpms.append(int(pt.get("rpm") or 0))
        times.append(round(rel_time, 3))
        drs_vals.append(int(raw_drs) if raw_drs is not None else None)

        if interp_x is not None and interp_y is not None:
            xs.append(interp_x[idx])
            ys.append(interp_y[idx])

    lap_num = int(selected_lap.get("lap_number") or 0)
    is_pit_out = bool(selected_lap.get("is_pit_out_lap"))
    is_pit_in = bool(next_lap.get("is_pit_out_lap")) if next_lap else False

    # Align integrated distance with static circuit length on clean racing laps (fixes ~1-2% 3.7Hz undershoot)
    if circuit_length_m and circuit_length_m > 0 and not is_pit_in and not is_pit_out and distances and distances[-1] > 0:
        ratio = circuit_length_m / distances[-1]
        if 0.93 <= ratio <= 1.07:
            distances = [round(d * ratio, 1) for d in distances]

    lap_seconds = float(duration) if duration is not None else (t_end - t_start).total_seconds()
    compound = _lookup_compound(session_key, driver_number, lap_num)

    payload: Dict[str, Any] = {
        "Distance": distances,
        "Speed": speeds,
        "Throttle": throttles,
        "Brake": brakes,
        "nGear": gears,
        "RPM": rpms,
        "Time": times,
        "DRS": drs_vals,
        "LapTime": _format_lap_time(lap_seconds),
        "LapTimeSeconds": round(lap_seconds, 3),
        "LapNumber": lap_num,
        "Compound": compound,
        "Abbreviation": (driver_meta or {}).get("Abbreviation") or driver_number,
        "TeamColor": (driver_meta or {}).get("TeamColor") or "",
        "IsPitInLap": is_pit_in,
        "IsPitOutLap": is_pit_out,
    }
    if xs and ys:
        payload["X"] = xs
        payload["Y"] = ys

    return payload


def _derive_session_outline(session_key: int) -> Optional[Dict[str, List[int]]]:
    """Solution 2 fallback: derive track outline from the session's fastest non-pit lap /location."""
    try:
        all_laps = _fetch_openf1("laps", params={"session_key": session_key})
        candidates = [
            lap
            for lap in all_laps
            if lap.get("lap_duration") is not None
            and float(lap["lap_duration"]) > 0
            and lap.get("date_start")
            and not lap.get("is_pit_out_lap")
        ]
        if not candidates:
            return None
        fastest = min(candidates, key=lambda l: float(l["lap_duration"]))
        t0 = datetime.fromisoformat(fastest["date_start"])
        t1 = t0 + timedelta(seconds=float(fastest["lap_duration"]))
        loc_pts = _fetch_location_window(session_key, str(fastest["driver_number"]), t0, t1)
        if len(loc_pts) < 10:
            return None
        return {
            "X": [int(round(p["x"])) for p in loc_pts],
            "Y": [int(round(p["y"])) for p in loc_pts],
        }
    except Exception as e:
        print(f"Failed deriving OpenF1 session outline: {e}")
        return None


def _build_full_race_driver_telemetry(
    session_key: int,
    driver_number: str,
    driver_laps: List[Dict[str, Any]],
    race_t_start: datetime,
    driver_meta: Optional[Dict[str, Any]],
    track_bbox: Optional[Tuple[float, float, float, float]] = None,
) -> Optional[Dict[str, Any]]:
    valid_laps = [l for l in driver_laps if l.get("date_start")]
    if not valid_laps:
        return None
    valid_laps.sort(key=lambda l: int(l.get("lap_number") or 0))

    driver_first_start = datetime.fromisoformat(valid_laps[0]["date_start"])
    last_lap = valid_laps[-1]
    last_start = datetime.fromisoformat(last_lap["date_start"])
    last_dur = last_lap.get("lap_duration")
    t_end = last_start + timedelta(seconds=float(last_dur)) if last_dur and float(last_dur) > 0 else last_start + timedelta(seconds=150)

    points = _fetch_openf1(
        "car_data",
        params={"session_key": session_key, "driver_number": driver_number},
        use_cache=True,
    )
    if not points:
        return None

    t_start_ts = race_t_start.timestamp()
    driver_start_ts = driver_first_start.timestamp()
    t_end_ts = t_end.timestamp()

    clean_car: List[Tuple[float, Dict[str, Any]]] = []
    seen_ts = set()
    for pt in sorted(points, key=lambda p: p.get("date") or ""):
        dt_str = pt.get("date")
        if not dt_str or dt_str in seen_ts:
            continue
        ts = datetime.fromisoformat(dt_str).timestamp()
        if ts < driver_start_ts - 0.5 or ts > t_end_ts + 0.5:
            continue
        seen_ts.add(dt_str)
        clean_car.append((ts, pt))

    if len(clean_car) < 2:
        return None

    # Downsample 2x (~2 Hz) in full-race mode to keep payloads fast while smooth with linear interpolation
    sampled_car = clean_car[::2]
    if sampled_car[-1][0] != clean_car[-1][0]:
        sampled_car.append(clean_car[-1])

    loc_raw = _fetch_openf1(
        "location",
        params={"session_key": session_key, "driver_number": driver_number},
        use_cache=True,
    )
    loc_pts: List[Dict[str, float]] = []
    seen_loc = set()
    for pt in sorted(loc_raw, key=lambda p: p.get("date") or ""):
        dt_str = pt.get("date")
        x = pt.get("x")
        y = pt.get("y")
        if not dt_str or x is None or y is None or dt_str in seen_loc:
            continue
        xf, yf = float(x), float(y)
        if not _is_on_circuit(xf, yf, track_bbox):
            continue
        ts = datetime.fromisoformat(dt_str).timestamp()
        if ts < driver_start_ts - 2.0 or ts > t_end_ts + 2.0:
            continue
        seen_loc.add(dt_str)
        loc_pts.append({"ts": ts, "x": xf, "y": yf})

    car_timestamps = [ts for ts, _ in sampled_car]
    interp_x, interp_y = _interpolate_xy(car_timestamps, loc_pts)

    stints = []
    try:
        stints = _fetch_openf1("stints", params={"session_key": session_key, "driver_number": driver_number})
    except Exception:
        stints = []

    def _compound_for_lap(lap_n: int) -> Optional[str]:
        for s in stints:
            ls, le = s.get("lap_start"), s.get("lap_end")
            if ls is not None and le is not None and int(ls) <= lap_n <= int(le):
                return s.get("compound")
        return None

    lap_transitions: List[Dict[str, Any]] = []
    for lap in valid_laps:
        lap_n = int(lap.get("lap_number") or 0)
        lap_ts = max(0.0, datetime.fromisoformat(lap["date_start"]).timestamp() - t_start_ts)
        lap_transitions.append({
            "time": round(lap_ts, 3),
            "lap": lap_n,
            "compound": _compound_for_lap(lap_n),
        })

    distances: List[float] = []
    speeds: List[float] = []
    throttles: List[float] = []
    brakes: List[int] = []
    gears: List[int] = []
    rpms: List[int] = []
    times: List[float] = []
    xs: List[Optional[int]] = []
    ys: List[Optional[int]] = []
    drs_vals: List[Optional[int]] = []

    prev_ts: Optional[float] = None
    prev_speed_ms = 0.0
    cum_distance = 0.0

    for idx, (ts, pt) in enumerate(sampled_car):
        rel_time = max(0.0, ts - t_start_ts)
        speed_kmh = float(pt.get("speed") or 0.0)
        speed_ms = speed_kmh / 3.6

        if prev_ts is None:
            cum_distance = speed_ms * rel_time
        else:
            cum_distance += 0.5 * (prev_speed_ms + speed_ms) * max(0.0, ts - prev_ts)

        prev_ts = ts
        prev_speed_ms = speed_ms

        raw_throttle = float(pt.get("throttle") or 0.0)
        raw_brake = float(pt.get("brake") or 0.0)
        raw_drs = pt.get("drs")

        distances.append(round(cum_distance, 1))
        speeds.append(round(speed_kmh, 1))
        throttles.append(round(min(100.0, max(0.0, raw_throttle)), 1))
        brakes.append(int(round(min(100.0, max(0.0, raw_brake)))))
        gears.append(int(pt.get("n_gear") or 0))
        rpms.append(int(pt.get("rpm") or 0))
        times.append(round(rel_time, 3))
        drs_vals.append(int(raw_drs) if raw_drs is not None else None)

        if interp_x is not None and interp_y is not None:
            xs.append(interp_x[idx])
            ys.append(interp_y[idx])

    total_seconds = max(0.0, t_end_ts - t_start_ts)
    total_laps = int(valid_laps[-1].get("lap_number") or len(valid_laps))

    payload: Dict[str, Any] = {
        "Distance": distances,
        "Speed": speeds,
        "Throttle": throttles,
        "Brake": brakes,
        "nGear": gears,
        "RPM": rpms,
        "Time": times,
        "DRS": drs_vals,
        "LapTime": _format_lap_time(total_seconds),
        "LapTimeSeconds": round(total_seconds, 3),
        "LapNumber": 1,
        "TotalLaps": total_laps,
        "IsFullRace": True,
        "LapTransitions": lap_transitions,
        "Compound": lap_transitions[0]["compound"] if lap_transitions else None,
        "Abbreviation": (driver_meta or {}).get("Abbreviation") or driver_number,
        "TeamColor": (driver_meta or {}).get("TeamColor") or "",
        "IsPitInLap": False,
        "IsPitOutLap": False,
    }
    if xs and ys:
        payload["X"] = xs
        payload["Y"] = ys

    return payload


def get_telemetry(
    year: int,
    event_name: str,
    session_name: str,
    driver_ids: List[str],
    lap_number: Optional[int] = None,
    full_race: bool = False,
) -> Dict[str, Any]:
    """Fetch per-driver lap or full-race telemetry + circuit geometry from OpenF1 + static geometry."""
    meeting, sess = _find_session(year, event_name, session_name)
    if not sess or not meeting:
        return {"telemetry": {}, "circuit_info": [], "circuit_rotation": 0.0, "track_outline": None}

    session_key = int(sess["session_key"])
    drivers_list = get_drivers(year, event_name, session_name)
    drivers_by_num = {d["DriverNumber"]: d for d in drivers_list}

    # Solution 3 primary: static circuit geometry keyed by circuit + layout year range
    static_circuit = circuit_geometry.find_static_circuit(
        year=year,
        circuit_key=meeting.get("circuit_key"),
        location=meeting.get("location"),
        event_name=event_name,
    )

    circuit_length_m = static_circuit.get("circuit_length_m") if static_circuit else None

    if static_circuit:
        circuit_info = static_circuit.get("corners", [])
        circuit_rotation = float(static_circuit.get("rotation") or 0.0)
        track_outline = static_circuit.get("outline")
    else:
        circuit_info = []
        circuit_rotation = 0.0
        track_outline = _derive_session_outline(session_key)

    track_bbox = _outline_bbox(track_outline)
    telemetry_data: Dict[str, Dict[str, Any]] = {}

    if full_race:
        driver_laps_map: Dict[str, List[Dict[str, Any]]] = {}
        start_candidates: List[datetime] = []
        for drv in driver_ids:
            drv_clean = drv.strip()
            if not drv_clean:
                continue
            raw_laps = _fetch_openf1(
                "laps",
                params={"session_key": session_key, "driver_number": drv_clean},
            )
            valid = [l for l in raw_laps if l.get("date_start")]
            if valid:
                valid.sort(key=lambda l: int(l.get("lap_number") or 0))
                driver_laps_map[drv_clean] = valid
                start_candidates.append(datetime.fromisoformat(valid[0]["date_start"]))

        if start_candidates:
            race_t_start = min(start_candidates)
            for drv_clean, drv_laps in driver_laps_map.items():
                tel = _build_full_race_driver_telemetry(
                    session_key=session_key,
                    driver_number=drv_clean,
                    driver_laps=drv_laps,
                    race_t_start=race_t_start,
                    driver_meta=drivers_by_num.get(drv_clean),
                    track_bbox=track_bbox,
                )
                if tel:
                    telemetry_data[drv_clean] = tel
    else:
        for drv in driver_ids:
            drv_clean = drv.strip()
            if not drv_clean:
                continue

            raw_laps = _fetch_openf1(
                "laps",
                params={"session_key": session_key, "driver_number": drv_clean},
            )
            if not raw_laps:
                continue

            raw_laps.sort(key=lambda l: int(l.get("lap_number") or 0))
            selected_idx: Optional[int] = None

            if lap_number is not None:
                for idx, lap in enumerate(raw_laps):
                    if lap.get("lap_number") == lap_number:
                        selected_idx = idx
                        break
            else:
                timed = [
                    (idx, lap)
                    for idx, lap in enumerate(raw_laps)
                    if lap.get("lap_duration") is not None and float(lap["lap_duration"]) > 0 and (lap.get("date_start") or idx + 1 < len(raw_laps))
                ]
                if timed:
                    selected_idx = min(timed, key=lambda pair: float(pair[1]["lap_duration"]))[0]

            if selected_idx is None:
                continue

            selected_lap = raw_laps[selected_idx]
            next_lap = raw_laps[selected_idx + 1] if selected_idx + 1 < len(raw_laps) else None

            tel = _build_lap_telemetry(
                session_key=session_key,
                driver_number=drv_clean,
                selected_lap=selected_lap,
                next_lap=next_lap,
                driver_meta=drivers_by_num.get(drv_clean),
                circuit_length_m=circuit_length_m,
                track_bbox=track_bbox,
            )
            if tel:
                telemetry_data[drv_clean] = tel

    if not track_outline and telemetry_data:
        for drv_tel in telemetry_data.values():
            raw_x = [v for v in (drv_tel.get("X") or []) if v is not None]
            raw_y = [v for v in (drv_tel.get("Y") or []) if v is not None]
            if len(raw_x) > 1 and len(raw_y) > 1:
                track_outline = {"X": raw_x, "Y": raw_y}
                break

    return {
        "telemetry": telemetry_data,
        "circuit_info": circuit_info,
        "circuit_rotation": circuit_rotation,
        "track_outline": track_outline,
    }
