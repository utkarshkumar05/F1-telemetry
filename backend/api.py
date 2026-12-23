from datetime import datetime
import os
from fastapi import APIRouter, HTTPException, Query
import fastf1
from fastf1.exceptions import DataNotLoadedError
import pandas as pd
import requests
from typing import Any, Dict, List, Optional

import circuit_geometry
import openf1_client

router = APIRouter()
REQUEST_TIMEOUT = 15
USE_FASTF1 = os.getenv("USE_FASTF1", "").lower() in ("1", "true", "yes")

# In-process cache for FastF1 session track outlines keyed by (year, event_name, session_name)
_fastf1_outline_cache: Dict[tuple, Dict[str, List[int]]] = {}


def _should_use_openf1_first(year: int, source: Optional[str]) -> bool:
    if source == "fastf1":
        return False
    if source == "openf1":
        return True
    return year >= 2023 and not USE_FASTF1


@router.get("/seasons")
def get_seasons():
    # OpenF1 covers 2023+; FastF1 (opt-in/cached) covers 2018-2022
    current_year = max(datetime.now().year, 2025)
    return list(range(current_year, 2017, -1))


@router.get("/events/{year}")
def get_events(year: int, source: Optional[str] = None):
    if _should_use_openf1_first(year, source):
        try:
            events = openf1_client.get_events(year)
            if events:
                return {"events": events}
        except Exception as e:
            print(f"OpenF1 schedule error for {year}, trying FastF1: {e}")

    try:
        if year < 2023 and not USE_FASTF1 and source != "fastf1":
            fastf1.Cache.offline_mode(True)
        schedule = fastf1.get_event_schedule(year)
        if "EventFormat" in schedule.columns:
            schedule = schedule[schedule["EventFormat"] != "testing"]
        if "EventName" in schedule.columns:
            schedule = schedule[~schedule["EventName"].astype(str).str.contains("Testing", case=False, na=False)]

        events = []
        for _, row in schedule.iterrows():
            events.append({
                "RoundNumber": int(row["RoundNumber"]),
                "Country": row["Country"],
                "Location": row["Location"],
                "OfficialEventName": row["OfficialEventName"],
                "EventDate": str(row["EventDate"]),
                "EventName": row["EventName"]
            })
        if events:
            return {"events": events}
    except Exception as e:
        print(f"FastF1 schedule error for {year}: {e}")
    finally:
        fastf1.Cache.offline_mode(False)

    if year >= 2023:
        try:
            return {"events": openf1_client.get_events(year)}
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))

    # Pre-2023 schedule fallback via Jolpica Ergast API when local FastF1 schedule isn't cached
    try:
        resp = requests.get(f"https://api.jolpi.ca/ergast/f1/{year}.json", timeout=REQUEST_TIMEOUT)
        if resp.status_code == 200:
            races = resp.json().get("MRData", {}).get("RaceTable", {}).get("Races", [])
            events = [
                {
                    "RoundNumber": int(r["round"]),
                    "Country": r["Circuit"]["Location"]["country"],
                    "Location": r["Circuit"]["Location"]["locality"],
                    "OfficialEventName": r["raceName"],
                    "EventDate": r["date"],
                    "EventName": r["raceName"],
                }
                for r in races
            ]
            if events:
                return {"events": events}
    except Exception as e:
        print(f"Jolpica schedule fallback failed for {year}: {e}")

    raise HTTPException(status_code=404, detail=f"No schedule available for {year}")


@router.get("/sessions/{year}/{event_name}")
def get_sessions(year: int, event_name: str, source: Optional[str] = None):
    if _should_use_openf1_first(year, source):
        try:
            sessions = openf1_client.get_sessions(year, event_name)
            if sessions:
                return {"sessions": sessions}
        except Exception as e:
            print(f"OpenF1 sessions error for {year} {event_name}: {e}")

    try:
        if year < 2023 and not USE_FASTF1 and source != "fastf1":
            fastf1.Cache.offline_mode(True)
        event = fastf1.get_event(year, event_name)
        sessions = []
        for i in range(1, 6):
            session_name = getattr(event, f"Session{i}", None)
            if session_name:
                sessions.append(session_name)
        if sessions:
            return {"sessions": sessions}
    except Exception as e:
        print(f"FastF1 sessions error for {year} {event_name}: {e}")
    finally:
        fastf1.Cache.offline_mode(False)

    if year >= 2023:
        try:
            return {"sessions": openf1_client.get_sessions(year, event_name)}
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))

    # Pre-2023 session fallback via Jolpica
    try:
        resp = requests.get(f"https://api.jolpi.ca/ergast/f1/{year}.json", timeout=REQUEST_TIMEOUT)
        if resp.status_code == 200:
            races = resp.json().get("MRData", {}).get("RaceTable", {}).get("Races", [])
            for r in races:
                if event_name.lower() in r["raceName"].lower() or r["raceName"].lower() in event_name.lower():
                    sessions = ["Practice 1", "Practice 2", "Practice 3"]
                    if "Sprint" in r:
                        sessions = ["Practice 1", "Qualifying", "Practice 2", "Sprint", "Race"]
                    else:
                        sessions.extend(["Qualifying", "Race"])
                    return {"sessions": sessions}
    except Exception as e:
        print(f"Jolpica sessions fallback failed for {year} {event_name}: {e}")

    raise HTTPException(status_code=404, detail="Sessions unavailable for selected event")


@router.get("/drivers/{year}/{event_name}/{session_name}")
def get_drivers(year: int, event_name: str, session_name: str, source: Optional[str] = None):
    if _should_use_openf1_first(year, source):
        try:
            openf1_drivers = openf1_client.get_drivers(year, event_name, session_name)
            if openf1_drivers:
                return {"drivers": openf1_drivers}
        except Exception as e:
            print(f"OpenF1 error loading drivers: {e}")

    driver_info = []
    laps_loaded = False
    try:
        if not USE_FASTF1 and source != "fastf1":
            fastf1.Cache.offline_mode(True)
        session = fastf1.get_session(year, event_name, session_name)
        session.load(telemetry=False, laps=True, weather=False)
        try:
            laps_loaded = not session.laps.empty
        except DataNotLoadedError:
            laps_loaded = False

        for drv in session.drivers:
            info = session.get_driver(drv)
            driver_info.append({
                "DriverNumber": info["DriverNumber"],
                "BroadcastName": info["BroadcastName"],
                "Abbreviation": info["Abbreviation"],
                "TeamName": info["TeamName"],
                "TeamColor": info["TeamColor"]
            })
    except Exception as e:
        print(f"FastF1 error loading drivers: {e}")
    finally:
        fastf1.Cache.offline_mode(False)

    if driver_info and laps_loaded and any(d.get("BroadcastName") for d in driver_info):
        return {"drivers": driver_info}

    if year >= 2023:
        try:
            openf1_drivers = openf1_client.get_drivers(year, event_name, session_name)
            if openf1_drivers:
                return {"drivers": openf1_drivers}
        except Exception as e:
            print(f"OpenF1 fallback error loading drivers: {e}")

    if driver_info:
        return {"drivers": driver_info}
    detail_msg = (
        f"Telemetry/driver data for {year} {event_name} ({session_name}) requires locally cached FastF1 data or F1TV Access (2023+ works automatically via OpenF1)."
        if year < 2023
        else "Drivers unavailable for the selected session"
    )
    raise HTTPException(status_code=404, detail=detail_msg)


@router.get("/laps/{year}/{event_name}/{session_name}/{driver_number}")
def get_laps(year: int, event_name: str, session_name: str, driver_number: str, source: Optional[str] = None):
    if _should_use_openf1_first(year, source):
        try:
            openf1_laps = openf1_client.get_laps(year, event_name, session_name, driver_number)
            if openf1_laps:
                return {"laps": openf1_laps}
        except Exception as e:
            print(f"OpenF1 error loading laps: {e}")

    try:
        if not USE_FASTF1 and source != "fastf1":
            fastf1.Cache.offline_mode(True)
        session = fastf1.get_session(year, event_name, session_name)
        session.load(telemetry=False, laps=True, weather=False)
        laps = session.laps.pick_drivers(driver_number)
        if not laps.empty:
            lap_nums = laps['LapNumber'].dropna().astype(int).tolist()
            if lap_nums:
                return {"laps": lap_nums}
    except (DataNotLoadedError, Exception) as e:
        print(f"FastF1 laps unavailable ({e})")
    finally:
        fastf1.Cache.offline_mode(False)

    if year >= 2023:
        try:
            openf1_laps = openf1_client.get_laps(year, event_name, session_name, driver_number)
            if openf1_laps:
                return {"laps": openf1_laps}
        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))

    detail_msg = (
        f"Lap data for {year} {event_name} ({session_name}) requires locally cached FastF1 data or F1TV Access (2023+ works automatically via OpenF1)."
        if year < 2023
        else "No lap data available for this driver/session"
    )
    raise HTTPException(status_code=404, detail=detail_msg)


def _clean_fastf1_telemetry(tel: pd.DataFrame) -> pd.DataFrame:
    """Drop NaN timestamps/coords, deduplicate timestamps, sort by Time, drop (0,0) glitches."""
    df = tel.copy()
    df = df.dropna(subset=["Time", "Distance", "Speed"])
    df = df.sort_values("Time")
    df = df[~df["Time"].duplicated(keep="first")]
    if "X" in df.columns and "Y" in df.columns:
        valid_xy = df["X"].notna() & df["Y"].notna() & ~((df["X"] == 0) & (df["Y"] == 0))
        # Keep rows if valid XY exists; if all XY missing, leave without XY
        if valid_xy.any():
            df = df[valid_xy]
    return df


def _serialize_fastf1_lap(
    session: Any,
    drv: str,
    selected_lap: pd.Series,
    tel_df: pd.DataFrame,
) -> Dict[str, Any]:
    clean = _clean_fastf1_telemetry(tel_df)
    drv_info = session.get_driver(drv)
    lap_time = selected_lap["LapTime"]
    lap_seconds = float(lap_time.total_seconds()) if pd.notna(lap_time) else None

    throttles = [round(min(100.0, max(0.0, float(v))), 1) if pd.notna(v) else 0.0 for v in clean["Throttle"]]
    brakes = [100 if bool(v) and pd.notna(v) else 0 for v in clean["Brake"]]
    drs_series = clean["DRS"] if "DRS" in clean.columns else None
    drs_vals = [int(v) if pd.notna(v) else None for v in drs_series] if drs_series is not None else [None] * len(clean)

    payload: Dict[str, Any] = {
        "Distance": [round(float(v), 1) for v in clean["Distance"]],
        "Speed": [round(float(v), 1) for v in clean["Speed"]],
        "Throttle": throttles,
        "Brake": brakes,
        "nGear": [int(v) if pd.notna(v) else 0 for v in clean["nGear"]],
        "RPM": [int(round(float(v))) if pd.notna(v) else 0 for v in clean["RPM"]],
        "Time": [round(float(v), 3) for v in clean["Time"].dt.total_seconds()],
        "DRS": drs_vals,
        "LapTime": str(lap_time),
        "LapTimeSeconds": round(lap_seconds, 3) if lap_seconds is not None else None,
        "LapNumber": int(selected_lap["LapNumber"]) if pd.notna(selected_lap.get("LapNumber")) else None,
        "Compound": str(selected_lap["Compound"]) if pd.notna(selected_lap.get("Compound")) else None,
        "Abbreviation": str(drv_info.get("Abbreviation") or drv),
        "TeamColor": str(drv_info.get("TeamColor") or ""),
        "IsPitInLap": bool(pd.notna(selected_lap.get("PitInTime"))),
        "IsPitOutLap": bool(pd.notna(selected_lap.get("PitOutTime"))),
    }

    if "X" in clean.columns and "Y" in clean.columns and clean["X"].notna().any():
        payload["X"] = [int(round(float(v))) for v in clean["X"]]
        payload["Y"] = [int(round(float(v))) for v in clean["Y"]]

    return payload


def _format_duration_str(seconds: Optional[float]) -> str:
    if seconds is None or seconds <= 0:
        return "NaT"
    total_s = int(seconds)
    hours, rem = divmod(total_s, 3600)
    minutes, secs = divmod(rem, 60)
    micros = int(round((seconds - total_s) * 1_000_000))
    return f"0 days {hours:02d}:{minutes:02d}:{secs:02d}.{micros:06d}"


def _serialize_fastf1_full_race(
    session: Any,
    drv: str,
    laps: pd.DataFrame,
    race_t0: pd.Timedelta,
) -> Optional[Dict[str, Any]]:
    tel = laps.get_telemetry()
    if tel is None or tel.empty or "SessionTime" not in tel.columns:
        return None

    df = tel.dropna(subset=["SessionTime", "Distance", "Speed"]).sort_values("SessionTime")
    df = df[~df["SessionTime"].duplicated(keep="first")]
    df = df[df["SessionTime"] >= race_t0]
    if "X" in df.columns and "Y" in df.columns:
        valid_xy = df["X"].notna() & df["Y"].notna() & ~((df["X"] == 0) & (df["Y"] == 0))
        if valid_xy.any():
            df = df[valid_xy]
    if df.empty:
        return None

    # Downsample 4x (~2 Hz) for smooth full-race playback without multi-megabyte payloads
    sampled = df.iloc[::4]
    drv_info = session.get_driver(drv)
    rel_times = (sampled["SessionTime"] - race_t0).dt.total_seconds()

    lap_transitions: List[Dict[str, Any]] = []
    for _, row in laps.iterrows():
        lap_start = row.get("LapStartTime")
        lap_num = row.get("LapNumber")
        if pd.isna(lap_start) or pd.isna(lap_num):
            continue
        lap_transitions.append({
            "time": round(max(0.0, float((lap_start - race_t0).total_seconds())), 3),
            "lap": int(lap_num),
            "compound": str(row["Compound"]) if pd.notna(row.get("Compound")) else None,
        })

    end_time = laps.iloc[-1].get("Time")
    total_sec = (
        float((end_time - race_t0).total_seconds())
        if pd.notna(end_time)
        else float(rel_times.iloc[-1])
    )
    total_laps = int(laps["LapNumber"].dropna().iloc[-1]) if not laps["LapNumber"].dropna().empty else len(laps)

    throttles = [round(min(100.0, max(0.0, float(v))), 1) if pd.notna(v) else 0.0 for v in sampled["Throttle"]]
    brakes = [100 if bool(v) and pd.notna(v) else 0 for v in sampled["Brake"]]
    drs_series = sampled["DRS"] if "DRS" in sampled.columns else None
    drs_vals = [int(v) if pd.notna(v) else None for v in drs_series] if drs_series is not None else [None] * len(sampled)

    payload: Dict[str, Any] = {
        "Distance": [round(float(v), 1) for v in sampled["Distance"]],
        "Speed": [round(float(v), 1) for v in sampled["Speed"]],
        "Throttle": throttles,
        "Brake": brakes,
        "nGear": [int(v) if pd.notna(v) else 0 for v in sampled["nGear"]],
        "RPM": [int(round(float(v))) if pd.notna(v) else 0 for v in sampled["RPM"]],
        "Time": [round(float(v), 3) for v in rel_times],
        "DRS": drs_vals,
        "LapTime": _format_duration_str(total_sec),
        "LapTimeSeconds": round(total_sec, 3),
        "LapNumber": 1,
        "TotalLaps": total_laps,
        "IsFullRace": True,
        "LapTransitions": lap_transitions,
        "Compound": lap_transitions[0]["compound"] if lap_transitions else None,
        "Abbreviation": str(drv_info.get("Abbreviation") or drv),
        "TeamColor": str(drv_info.get("TeamColor") or ""),
        "IsPitInLap": False,
        "IsPitOutLap": False,
    }
    if "X" in sampled.columns and "Y" in sampled.columns and sampled["X"].notna().any():
        payload["X"] = [int(round(float(v))) for v in sampled["X"]]
        payload["Y"] = [int(round(float(v))) for v in sampled["Y"]]

    return payload


@router.get("/telemetry")
def get_telemetry(
    year: int,
    event_name: str,
    session_name: str,
    driver_ids: str = Query(..., description="Comma separated driver numbers"),
    lap_number: Optional[int] = None,
    full_race: bool = False,
    source: Optional[str] = None,
):
    print(f"Request: year={year}, event={event_name}, session={session_name}, drivers={driver_ids}, lap={lap_number}, full_race={full_race}")
    drivers = [d.strip() for d in driver_ids.split(",") if d.strip()]

    # OpenF1 primary path for 2023+ (no F1TV login stall)
    if _should_use_openf1_first(year, source):
        try:
            openf1_res = openf1_client.get_telemetry(
                year=year,
                event_name=event_name,
                session_name=session_name,
                driver_ids=drivers,
                lap_number=lap_number,
                full_race=full_race,
            )
            if openf1_res.get("telemetry"):
                return openf1_res
        except Exception as e:
            print(f"OpenF1 primary telemetry error: {e}")

    # FastF1 path (opt-in via USE_FASTF1=true / source=fastf1, or offline cached sessions for <2023)
    telemetry_data: Dict[str, Any] = {}
    circuit_info_data: List[Dict[str, Any]] = []
    circuit_rotation = 0.0
    track_outline: Optional[Dict[str, List[int]]] = None

    try:
        if not USE_FASTF1 and source != "fastf1":
            fastf1.Cache.offline_mode(True)
        session = fastf1.get_session(year, event_name, session_name)
        session.load(telemetry=True, laps=True, weather=False)

        try:
            session_laps = session.laps
            fastf1_laps_available = not session_laps.empty
        except DataNotLoadedError:
            session_laps = None
            fastf1_laps_available = False

        if fastf1_laps_available and session_laps is not None:
            if full_race:
                drv_laps_map: Dict[str, pd.DataFrame] = {}
                t0_candidates: List[pd.Timedelta] = []
                for drv in drivers:
                    try:
                        laps = session_laps.pick_drivers(drv)
                    except Exception:
                        continue
                    if not laps.empty and pd.notna(laps.iloc[0].get("LapStartTime")):
                        drv_laps_map[drv] = laps
                        t0_candidates.append(laps.iloc[0]["LapStartTime"])

                if t0_candidates:
                    race_t0 = min(t0_candidates)
                    for drv, laps in drv_laps_map.items():
                        try:
                            full_tel = _serialize_fastf1_full_race(session, drv, laps, race_t0)
                            if full_tel:
                                telemetry_data[drv] = full_tel
                        except Exception as e:
                            print(f"FastF1 full race error for {drv}: {e}")
            else:
                for drv in drivers:
                    try:
                        laps = session_laps.pick_drivers(drv)
                    except Exception:
                        continue
                    if laps.empty:
                        continue

                    if lap_number:
                        selected = laps[laps["LapNumber"] == lap_number]
                        if selected.empty:
                            continue
                        selected_lap = selected.iloc[0]
                    else:
                        selected_lap = laps.pick_fastest()

                    if selected_lap is None or pd.isna(selected_lap["LapTime"]):
                        continue

                    try:
                        tel = selected_lap.get_telemetry()
                    except Exception:
                        continue
                    if tel is None or tel.empty:
                        continue

                    telemetry_data[drv] = _serialize_fastf1_lap(session, drv, selected_lap, tel)

            # Prefer static geometry if available; otherwise use FastF1 circuit_info + fastest lap outline
            location = str(getattr(session.event, "Location", "") or "")
            static_circuit = circuit_geometry.find_static_circuit(
                year=year,
                location=location,
                event_name=event_name,
            )
            if static_circuit:
                circuit_info_data = static_circuit.get("corners", [])
                circuit_rotation = float(static_circuit.get("rotation") or 0.0)
                track_outline = static_circuit.get("outline")
            else:
                try:
                    circuit = session.get_circuit_info()
                    if circuit is not None:
                        circuit_rotation = float(getattr(circuit, "rotation", 0.0) or 0.0)
                        for _, row in circuit.corners.iterrows():
                            circuit_info_data.append({
                                "Number": str(row["Number"]),
                                "Letter": str(row["Letter"]),
                                "Distance": round(float(row["Distance"]), 1),
                                "X": int(round(float(row["X"]))) if pd.notna(row.get("X")) else None,
                                "Y": int(round(float(row["Y"]))) if pd.notna(row.get("Y")) else None,
                                "Angle": round(float(row["Angle"]), 2) if pd.notna(row.get("Angle")) else None,
                            })
                except Exception as e:
                    print(f"Could not load circuit info: {e}")

                outline_key = (year, event_name, session_name)
                if outline_key in _fastf1_outline_cache:
                    track_outline = _fastf1_outline_cache[outline_key]
                else:
                    try:
                        fastest_session_lap = session_laps.pick_fastest()
                        if fastest_session_lap is not None:
                            pos = fastest_session_lap.get_pos_data()
                            if pos is not None and not pos.empty and "X" in pos.columns and "Y" in pos.columns:
                                valid_pos = pos[pos["X"].notna() & pos["Y"].notna() & ~((pos["X"] == 0) & (pos["Y"] == 0))]
                                if len(valid_pos) >= 10:
                                    sampled = valid_pos.iloc[::2]
                                    track_outline = {
                                        "X": [int(round(float(v))) for v in sampled["X"]],
                                        "Y": [int(round(float(v))) for v in sampled["Y"]],
                                    }
                                    _fastf1_outline_cache[outline_key] = track_outline
                    except Exception as e:
                        print(f"Could not build FastF1 track outline: {e}")
    except Exception as e:
        print(f"FastF1 telemetry load failed: {e}")
    finally:
        fastf1.Cache.offline_mode(False)

    if telemetry_data:
        return {
            "telemetry": telemetry_data,
            "circuit_info": circuit_info_data,
            "circuit_rotation": circuit_rotation,
            "track_outline": track_outline,
        }

    # Final fallback to OpenF1 for 2023+ when source=fastf1 failed
    if year >= 2023:
        try:
            openf1_res = openf1_client.get_telemetry(
                year=year,
                event_name=event_name,
                session_name=session_name,
                driver_ids=drivers,
                lap_number=lap_number,
                full_race=full_race,
            )
            if openf1_res.get("telemetry"):
                return openf1_res
        except Exception as e:
            print(f"OpenF1 telemetry fallback failed: {e}")

    raise HTTPException(
        status_code=404,
        detail="Telemetry data is unavailable for the selected session/drivers",
    )

@router.get("/history/drivers")
def get_history_drivers(year: Optional[int] = None):
    try:
        url = f"https://api.jolpi.ca/ergast/f1/{year}/drivers.json?limit=1000" if year else "https://api.jolpi.ca/ergast/f1/drivers.json?limit=1000"
        response = requests.get(url, timeout=REQUEST_TIMEOUT)
        data = response.json()
        drivers = data['MRData']['DriverTable']['Drivers']
        return {"drivers": drivers}
    except Exception as e:
        print(f"Error fetching drivers: {e}")
        return {"drivers": []}

@router.get("/history/constructors")
def get_history_constructors(year: Optional[int] = None):
    try:
        url = f"https://api.jolpi.ca/ergast/f1/{year}/constructors.json?limit=1000" if year else "https://api.jolpi.ca/ergast/f1/constructors.json?limit=1000"
        response = requests.get(url, timeout=REQUEST_TIMEOUT)
        data = response.json()
        constructors = data['MRData']['ConstructorTable']['Constructors']
        return {"constructors": constructors}
    except Exception as e:
        print(f"Error fetching constructors: {e}")
        return {"constructors": []}

@router.get("/history/circuits")
def get_history_circuits(year: Optional[int] = None):
    try:
        url = f"https://api.jolpi.ca/ergast/f1/{year}/circuits.json?limit=1000" if year else "https://api.jolpi.ca/ergast/f1/circuits.json?limit=1000"
        response = requests.get(url, timeout=REQUEST_TIMEOUT)
        data = response.json()
        circuits = data['MRData']['CircuitTable']['Circuits']
        return {"circuits": circuits}
    except Exception as e:
        print(f"Error fetching circuits: {e}")
        return {"circuits": []}

@router.get("/history")
def get_history(
    season: Optional[int] = None,
    driver: Optional[str] = None,
    constructor: Optional[str] = None,
    circuit: Optional[str] = None
):
    try:
        # Build Ergast API URL (using jolpi.ca successor)
        base = "https://api.jolpi.ca/ergast/f1"
        if season:
            base += f"/{season}"
            
        if driver:
            base += f"/drivers/{driver}"
            
        if constructor:
            base += f"/constructors/{constructor}"
            
        if circuit:
            base += f"/circuits/{circuit}"
            
        base += "/results.json?limit=200"
        
        print(f"Fetching history from: {base}")
        response = requests.get(base, timeout=REQUEST_TIMEOUT)
        if response.status_code != 200:
             return {"history": [], "error": "Failed to fetch from Ergast API"}
             
        data = response.json()
        race_table = data['MRData']['RaceTable']
        races = race_table.get('Races', [])
        
        history_data = []
        for race in races:
            race_name = race['raceName']
            date = race['date']
            season_val = race['season']
            round_val = race['round']
            circuit_name = race['Circuit']['circuitName']
            
            for result in race.get('Results', []):
                # Check filters that might not be in URL (Ergast URL structure is complex)
                # But we constructed URL to filter, so results should be correct.
                
                # Extract Fastest Lap
                fastest_lap = result.get('FastestLap', {})
                fastest_lap_time = fastest_lap.get('Time', {}).get('time', '-')
                fastest_lap_speed = fastest_lap.get('AverageSpeed', {}).get('speed', '-')
                
                history_data.append({
                    "season": season_val,
                    "round": round_val,
                    "raceName": race_name,
                    "date": date,
                    "circuit": circuit_name,
                    "position": result['position'],
                    "positionText": result['positionText'],
                    "points": result['points'],
                    "driver": result['Driver']['givenName'] + " " + result['Driver']['familyName'],
                    "driverId": result['Driver']['driverId'],
                    "constructor": result['Constructor']['name'],
                    "constructorId": result['Constructor']['constructorId'],
                    "grid": result['grid'],
                    "laps": result['laps'],
                    "status": result['status'],
                    "fastestLapTime": fastest_lap_time,
                    "fastestLapSpeed": fastest_lap_speed,
                    "fastestLapRank": fastest_lap.get('rank', '-')
                })
                
        return {"history": history_data}

    except Exception as e:
        print(f"Error getting history: {e}")
        raise HTTPException(status_code=500, detail=str(e))
@router.get("/history/standings/{year}")
def get_standings(year: int):
    try:
        url = f"https://api.jolpi.ca/ergast/f1/{year}/driverStandings.json"
        response = requests.get(url, timeout=REQUEST_TIMEOUT)
        data = response.json()
        standings_list = data['MRData']['StandingsTable']['StandingsLists']
        
        if not standings_list:
            return {"standings": []}
            
        driver_standings = standings_list[0]['DriverStandings']
        
        formatted_standings = []
        for item in driver_standings:
            formatted_standings.append({
                "position": item['position'],
                "points": item['points'],
                "wins": item['wins'],
                "driverId": item['Driver']['driverId'],
                "driverNumber": item['Driver'].get('permanentNumber', ''),
                "driverName": f"{item['Driver']['givenName']} {item['Driver']['familyName']}",
                "constructor": item['Constructors'][0]['name'] if item['Constructors'] else "Unknown"
            })
            
        return {"standings": formatted_standings}
    except Exception as e:
        print(f"Error fetching standings: {e}")
        return {"standings": []}
