from fastapi import APIRouter, HTTPException, Query
import fastf1
import pandas as pd
import numpy as np
import requests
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
                "LapTime": str(selected_lap['LapTime'])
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

@router.get("/history/drivers")
def get_history_drivers(year: Optional[int] = None):
    try:
        url = f"https://api.jolpi.ca/ergast/f1/{year}/drivers.json?limit=1000" if year else "https://api.jolpi.ca/ergast/f1/drivers.json?limit=1000"
        response = requests.get(url)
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
        response = requests.get(url)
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
        response = requests.get(url)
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
        response = requests.get(base)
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
        response = requests.get(url)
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
