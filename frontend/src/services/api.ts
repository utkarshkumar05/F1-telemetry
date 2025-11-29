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

export interface TelemetryPoint {
    Distance: number;
    Speed: number;
    Throttle: number;
    Brake: number;
    nGear: number;
    RPM: number;
    Time: number;
}

export interface TelemetryData {
    Distance: number[];
    Speed: number[];
    Throttle: number[];
    Brake: number[];
    nGear: number[];
    RPM: number[];
    Time: number[];
    LapTime: string;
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

    getTelemetry: async (year: number, eventName: string, sessionName: string, driverIds: string[], lapNumber?: number) => {
        const response = await axios.get<{ telemetry: Record<string, TelemetryData>, circuit_info: any[] }>(`${API_URL}/telemetry`, {
            params: {
                year,
                event_name: eventName,
                session_name: sessionName,
                driver_ids: driverIds.join(','),
                lap_number: lapNumber
            }
        });
        return response.data;
    },

    getHistory: async (filterType: 'driver' | 'constructor' | 'track', filterValue?: string) => {
        const response = await axios.get<{ history: any[] }>(`${API_URL}/history`, {
            params: {
                filter_type: filterType,
                filter_value: filterValue
            }
        });
        return response.data.history;
    }
};
