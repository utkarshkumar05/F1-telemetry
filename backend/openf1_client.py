from collections import OrderedDict
from datetime import datetime, timedelta
import time
from typing import Any, Dict, List, Optional
import unicodedata
from urllib.parse import quote

import requests

OPENF1_BASE_URL = "https://api.openf1.org/v1"
REQUEST_TIMEOUT = 15
_MAX_CACHE_ENTRIES = 256

_http = requests.Session()
_response_cache: "OrderedDict[str, Any]" = OrderedDict()


def _normalize_name(value: str) -> str:
    """Strip diacritics and normalize whitespace/casing for event matching."""
    decomposed = unicodedata.normalize("NFKD", value or "")
    ascii_text = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(ascii_text.casefold().split())


def _cache_get(key: str) -> Optional[Any]:
    if key in _response_cache:
        _response_cache.move_to_end(key)
        return _response_cache[key]
    return None


def _cache_set(key: str, value: Any) -> None:
    _response_cache[key] = value
    _response_cache.move_to_end(key)
    while len(_response_cache) > _MAX_CACHE_ENTRIES:
        _response_cache.popitem(last=False)


def _fetch_openf1(
    endpoint: str,
    params: Optional[Dict[str, Any]] = None,
    raw_query: Optional[str] = None,
    use_cache: bool = True,
) -> List[Dict[str, Any]]:
    """Query an OpenF1 REST endpoint with optional in-memory caching and 429 retry."""
    url = f"{OPENF1_BASE_URL}/{endpoint.lstrip('/')}"
    if raw_query:
        url = f"{url}?{raw_query}"
        cache_key = url
    else:
        sorted_items = tuple(sorted((params or {}).items()))
        cache_key = f"{url}?{sorted_items}"

    if use_cache:
        cached = _cache_get(cache_key)
        if cached is not None:
            return cached

    for attempt in range(2):
        resp = _http.get(url, params=None if raw_query else params, timeout=REQUEST_TIMEOUT)
        if resp.status_code == 429 and attempt == 0:
            time.sleep(0.6)
            continue
        if resp.status_code == 404:
            return []
        resp.raise_for_status()
        data = resp.json()
        if not isinstance(data, list):
            return []
        if use_cache and data:
            _cache_set(cache_key, data)
        return data

    return []


def _is_testing_meeting(meeting: Dict[str, Any]) -> bool:
    name = (meeting.get("meeting_name") or "").lower()
    official = (meeting.get("meeting_official_name") or "").lower()
    return "testing" in name or "pre-season" in official


def get_events(year: int) -> List[Dict[str, Any]]:
    """Fetch championship events for a season from OpenF1, excluding testing."""
    meetings = _fetch_openf1("meetings", params={"year": year})
    race_meetings = [m for m in meetings if not _is_testing_meeting(m)]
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
    meetings = _fetch_openf1("meetings", params={"year": year})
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


def _find_session_key(year: int, event_name: str, session_name: str) -> Optional[int]:
    meeting = _find_meeting(year, event_name)
    if not meeting:
        return None
    sessions = _fetch_openf1("sessions", params={"meeting_key": meeting["meeting_key"]})
    target = _normalize_name(session_name)

    for sess in sessions:
        if _normalize_name(sess.get("session_name", "")) == target:
            return int(sess["session_key"])

    for sess in sessions:
        if target in _normalize_name(sess.get("session_name", "")):
            return int(sess["session_key"])

    return None


def get_drivers(year: int, event_name: str, session_name: str) -> List[Dict[str, Any]]:
    """Fetch driver metadata for a session from OpenF1."""
    session_key = _find_session_key(year, event_name, session_name)
    if session_key is None:
        return []

    raw_drivers = _fetch_openf1("drivers", params={"session_key": session_key})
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
    """Fetch completed/recorded lap numbers for a driver from OpenF1."""
    session_key = _find_session_key(year, event_name, session_name)
    if session_key is None:
        return []

    raw_laps = _fetch_openf1(
        "laps",
        params={"session_key": session_key, "driver_number": driver_number},
    )
    lap_numbers = sorted({int(lap["lap_number"]) for lap in raw_laps if lap.get("lap_number") is not None})
    return lap_numbers


def _format_lap_time(duration_seconds: Optional[float]) -> str:
    if duration_seconds is None or duration_seconds <= 0:
        return "NaT"
    td = timedelta(seconds=float(duration_seconds))
    total_seconds = int(td.total_seconds())
    hours, rem = divmod(total_seconds, 3600)
    minutes, seconds = divmod(rem, 60)
    micros = td.microseconds
    return f"0 days {hours:02d}:{minutes:02d}:{seconds:02d}.{micros:06d}"


def _build_lap_telemetry(
    session_key: int,
    driver_number: str,
    selected_lap: Dict[str, Any],
    next_lap: Optional[Dict[str, Any]],
) -> Optional[Dict[str, Any]]:
    date_start_str = selected_lap.get("date_start")
    if not date_start_str:
        return None

    t_start = datetime.fromisoformat(date_start_str)
    duration = selected_lap.get("lap_duration")

    if duration is not None and float(duration) > 0:
        t_end = t_start + timedelta(seconds=float(duration))
    elif next_lap and next_lap.get("date_start"):
        t_end = datetime.fromisoformat(next_lap["date_start"])
    else:
        return None

    raw_query = (
        f"session_key={session_key}"
        f"&driver_number={driver_number}"
        f"&date>={quote(t_start.isoformat())}"
        f"&date<={quote(t_end.isoformat())}"
    )
    points = _fetch_openf1("car_data", raw_query=raw_query, use_cache=False)
    if not points:
        return None

    points.sort(key=lambda p: p["date"])

    distances: List[float] = []
    speeds: List[float] = []
    throttles: List[float] = []
    brakes: List[bool] = []
    gears: List[int] = []
    rpms: List[int] = []
    times: List[float] = []

    prev_dt: Optional[datetime] = None
    prev_speed_ms = 0.0
    cum_distance = 0.0

    for pt in points:
        dt = datetime.fromisoformat(pt["date"])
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

        distances.append(round(cum_distance, 3))
        speeds.append(speed_kmh)
        throttles.append(float(pt.get("throttle") or 0.0))
        brakes.append(bool((pt.get("brake") or 0) > 0))
        gears.append(int(pt.get("n_gear") or 0))
        rpms.append(int(pt.get("rpm") or 0))
        times.append(round(rel_time, 4))

    return {
        "Distance": distances,
        "Speed": speeds,
        "Throttle": throttles,
        "Brake": brakes,
        "nGear": gears,
        "RPM": rpms,
        "Time": times,
        "LapTime": _format_lap_time(duration if duration is not None else (t_end - t_start).total_seconds()),
    }


def get_telemetry(
    year: int,
    event_name: str,
    session_name: str,
    driver_ids: List[str],
    lap_number: Optional[int] = None,
) -> Dict[str, Dict[str, Any]]:
    """Fetch per-driver lap telemetry from OpenF1 in the FastF1 response format."""
    session_key = _find_session_key(year, event_name, session_name)
    if session_key is None:
        return {}

    telemetry_data: Dict[str, Dict[str, Any]] = {}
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
                if lap.get("lap_duration") is not None and float(lap["lap_duration"]) > 0 and lap.get("date_start")
            ]
            if timed:
                selected_idx = min(timed, key=lambda pair: float(pair[1]["lap_duration"]))[0]

        if selected_idx is None:
            continue

        selected_lap = raw_laps[selected_idx]
        next_lap = raw_laps[selected_idx + 1] if selected_idx + 1 < len(raw_laps) else None

        tel = _build_lap_telemetry(session_key, drv_clean, selected_lap, next_lap)
        if tel:
            telemetry_data[drv_clean] = tel

    return telemetry_data
