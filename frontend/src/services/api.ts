import axios from 'axios';

const API_URL = 'http://localhost:8001/api';

export interface Event {
    RoundNumber: number;
    Country: string;
    Location: string;
    OfficialEventName: string;
    EventDate: string;
    EventName: string;
}

export interface Driver {
    DriverNumber: string;
    BroadcastName: string;
    Abbreviation: string;
    TeamName: string;
    TeamColor: string;
}

export interface CircuitCorner {
    Number: string;
    Letter: string;
    Distance: number;
    X?: number | null;
    Y?: number | null;
    Angle?: number | null;
}

export interface TrackOutline {
    X: number[];
    Y: number[];
}

export interface TelemetryPoint {
    Distance: number;
    Speed: number;
    Throttle: number;
    Brake: number;
    nGear: number;
    RPM: number;
    Time: number;
}

export interface LapTransition {
    time: number;
    lap: number;
    compound?: string | null;
}

export interface TelemetryData {
    Distance: number[];
    Speed: number[];
    Throttle: number[];
    Brake: (number | boolean)[];
    nGear: number[];
    RPM: number[];
    Time: number[];
    X?: (number | null)[];
    Y?: (number | null)[];
    DRS?: (number | null)[];
    LapTime: string;
    LapTimeSeconds?: number | null;
    LapNumber?: number | null;
    TotalLaps?: number | null;
    IsFullRace?: boolean;
    LapTransitions?: LapTransition[];
    Compound?: string | null;
    Abbreviation?: string;
    TeamColor?: string;
    IsPitInLap?: boolean;
    IsPitOutLap?: boolean;
}

export interface TelemetryResponse {
    telemetry: Record<string, TelemetryData>;
    circuit_info: CircuitCorner[];
    circuit_rotation?: number;
    track_outline?: TrackOutline | null;
}

export const api = {
    getSeasons: async () => {
        const response = await axios.get<number[]>(`${API_URL}/seasons`);
        return response.data;
    },

    getEvents: async (year: number) => {
        const response = await axios.get<{ events: Event[] }>(`${API_URL}/events/${year}`);
        return response.data.events;
    },

    getSessions: async (year: number, eventName: string) => {
        const response = await axios.get<{ sessions: string[] }>(`${API_URL}/sessions/${year}/${eventName}`);
        return response.data.sessions;
    },

    getDrivers: async (year: number, eventName: string, sessionName: string) => {
        const response = await axios.get<{ drivers: Driver[] }>(`${API_URL}/drivers/${year}/${eventName}/${sessionName}`);
        return response.data.drivers;
    },

    getLaps: async (year: number, eventName: string, sessionName: string, driverNumber: string) => {
        const response = await axios.get<{ laps: number[] }>(`${API_URL}/laps/${year}/${eventName}/${sessionName}/${driverNumber}`);
        return response.data.laps;
    },

    getTelemetry: async (
        year: number,
        eventName: string,
        sessionName: string,
        driverIds: string[],
        lapNumber?: number,
        fullRace?: boolean
    ) => {
        const response = await axios.get<TelemetryResponse>(`${API_URL}/telemetry`, {
            params: {
                year,
                event_name: eventName,
                session_name: sessionName,
                driver_ids: driverIds.join(','),
                lap_number: lapNumber,
                full_race: fullRace || undefined
            }
        });
        return response.data;
    },

    getHistoryDrivers: async (year?: number) => {
        const response = await axios.get<{ drivers: any[] }>(`${API_URL}/history/drivers`, {
            params: { year }
        });
        return response.data.drivers;
    },

    getHistoryConstructors: async (year?: number) => {
        const response = await axios.get<{ constructors: any[] }>(`${API_URL}/history/constructors`, {
            params: { year }
        });
        return response.data.constructors;
    },

    getHistoryCircuits: async (year?: number) => {
        const response = await axios.get<{ circuits: any[] }>(`${API_URL}/history/circuits`, {
            params: { year }
        });
        return response.data.circuits;
    },

    getStandings: async (year: number) => {
        const response = await axios.get<{ standings: any[] }>(`${API_URL}/history/standings/${year}`);
        return response.data.standings;
    },

    getHistory: async (filters: { season?: number, driver?: string, constructor?: string, circuit?: string }) => {
        const response = await axios.get<{ history: any[] }>(`${API_URL}/history`, {
            params: filters
        });
        return response.data.history;
    }
};
