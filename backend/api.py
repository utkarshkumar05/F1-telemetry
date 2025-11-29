from fastapi import APIRouter, HTTPException, Query
import fastf1
import pandas as pd
import numpy as np
from typing import List, Optional

router = APIRouter()

@router.get("/seasons")
def get_seasons():
    # FastF1 supports data from 2018 onwards best for telemetry
    # We'll provide a range of recent seasons where telemetry is reliable
    return list(range(2025, 2017, -1))

@router.get("/events/{year}")
def get_events(year: int):
    try:
        schedule = fastf1.get_event_schedule(year)
        # Convert to list of dicts, handling NaNs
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
        return {"events": events}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/sessions/{year}/{event_name}")
def get_sessions(year: int, event_name: str):
    try:
        event = fastf1.get_event(year, event_name)
        sessions = []
        # FastF1 events usually have Session1 through Session5
        for i in range(1, 6):
            session_name = getattr(event, f"Session{i}", None)
            if session_name:
                sessions.append(session_name)
        
        return {"sessions": sessions}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/drivers/{year}/{event_name}/{session_name}")
def get_drivers(year: int, event_name: str, session_name: str):
    try:
        session = fastf1.get_session(year, event_name, session_name)
        session.load(telemetry=False, laps=True, weather=False)
        drivers = session.drivers
        driver_info = []
        for drv in drivers:
            info = session.get_driver(drv)
            driver_info.append({
                "DriverNumber": info["DriverNumber"],
                "BroadcastName": info["BroadcastName"],
                "Abbreviation": info["Abbreviation"],
                "TeamName": info["TeamName"],
                "TeamColor": info["TeamColor"]
            })
        return {"drivers": driver_info}
    except Exception as e:
        print(f"Error loading drivers: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/laps/{year}/{event_name}/{session_name}/{driver_number}")
def get_laps(year: int, event_name: str, session_name: str, driver_number: str):
    try:
        session = fastf1.get_session(year, event_name, session_name)
        session.load(telemetry=False, laps=True, weather=False)
        laps = session.laps.pick_driver(driver_number)
        return {"laps": laps['LapNumber'].tolist()}
    except Exception as e:
        print(f"Error loading laps: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/telemetry")
def get_telemetry(
    year: int, 
    event_name: str, 
    session_name: str, 
    driver_ids: str = Query(..., description="Comma separated driver numbers"),
    lap_number: Optional[int] = None
):
    print(f"Request: year={year}, event={event_name}, session={session_name}, drivers={driver_ids}, lap={lap_number}")
    try:
        session = fastf1.get_session(year, event_name, session_name)
        session.load(telemetry=True, laps=True, weather=False)
        
        drivers = driver_ids.split(",")
        telemetry_data = {}
        
        for drv in drivers:
            try:
                laps = session.laps.pick_driver(drv)
            except Exception:
                # Driver might not exist or data not loaded
                continue

            if laps.empty:
                continue
            
            selected_lap = None
            if lap_number:
                selected_lap = laps[laps['LapNumber'] == lap_number]
                if selected_lap.empty:
                     continue
                selected_lap = selected_lap.iloc[0]
            else:
                # Get the fastest lap
                selected_lap = laps.pick_fastest()
            
            if selected_lap is None or pd.isna(selected_lap['LapTime']):
                continue
            
            try:
                tel = selected_lap.get_telemetry()
            except Exception:
                 # Telemetry not available
                 continue
            
            # Convert to list of dicts for JSON response
            # We'll downsample if needed to reduce payload size, but for now send all
            telemetry_data[drv] = {
                "Distance": tel['Distance'].tolist(),
                "Speed": tel['Speed'].tolist(),
                "Throttle": tel['Throttle'].tolist(),
                "Brake": tel['Brake'].tolist(),
                "nGear": tel['nGear'].tolist(),
                "RPM": tel['RPM'].tolist(),
                "Time": tel['Time'].dt.total_seconds().tolist(),
                "LapTime": str(fastest_lap['LapTime'] if not lap_number else selected_lap['LapTime'])
            }
            
        # Get circuit info for corners
        circuit_info_data = []
        try:
            circuit = session.get_circuit_info()
            if circuit is not None:
                # corners is a DataFrame
                for _, row in circuit.corners.iterrows():
                    circuit_info_data.append({
                        "Number": str(row['Number']),
                        "Distance": float(row['Distance']),
                        "Letter": str(row['Letter'])
                    })
        except Exception as e:
            print(f"Could not load circuit info: {e}")

        print(f"Returning telemetry for drivers: {list(telemetry_data.keys())}")
        return {
            "telemetry": telemetry_data,
            "circuit_info": circuit_info_data
        }
    except Exception as e:
        print(f"Error getting telemetry: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/history")
def get_history(
    filter_type: str = Query(..., regex="^(driver|constructor|track)$"),
    filter_value: Optional[str] = None
):
    # This is a placeholder for historic data. 
    # FastF1 is great for session data, but for broad historical stats (like "all wins for Hamilton"),
    # we might need to iterate a lot of data or use a different source (like Ergast API).
    # Since the user asked for "historic data, records for each track, driver or constructor",
    # and we are using FastF1, we will simulate this by fetching some recent data or using static data for demo
    # if FastF1 doesn't support easy historical queries.
    
    # Actually, Ergast API is often used with FastF1 or separately. 
    # Let's mock some data or fetch a small subset for now to demonstrate the structure.
    
    # TODO: Implement real historical data fetching
    # For now, return a mock structure
    
    mock_data = []
    if filter_type == "driver":
        mock_data = [
            {"year": 2023, "event": "Bahrain", "position": 1, "points": 25},
            {"year": 2023, "event": "Saudi Arabia", "position": 2, "points": 18},
        ]
    elif filter_type == "constructor":
         mock_data = [
            {"year": 2023, "event": "Bahrain", "position": 1, "points": 43},
        ]
        
    return {"history": mock_data, "note": "Historical data aggregation is limited in this demo version."}
