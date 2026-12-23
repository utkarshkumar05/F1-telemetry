import { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { api } from '../services/api';
import type { CircuitCorner, Event, Driver, TelemetryData } from '../services/api';
import { buildAlignedChartData } from '../lib/replay';
import {
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
    ResponsiveContainer,
    ReferenceLine,
    Label
} from 'recharts';

function extractApiError(err: unknown, fallback: string): string {
    if (axios.isAxiosError(err)) {
        const detail = err.response?.data?.detail;
        if (typeof detail === 'string' && detail.trim()) {
            return detail;
        }
    }
    return fallback;
}

const Telemetry = () => {
    const [seasons, setSeasons] = useState<number[]>([]);
    const [events, setEvents] = useState<Event[]>([]);
    const [sessions, setSessions] = useState<string[]>([]);
    const [drivers, setDrivers] = useState<Driver[]>([]);
    const [availableLaps, setAvailableLaps] = useState<number[]>([]);

    const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
    const [selectedEvent, setSelectedEvent] = useState<string>('');
    const [selectedSession, setSelectedSession] = useState<string>('');
    const [selectedDrivers, setSelectedDrivers] = useState<string[]>([]);
    const [selectedLap, setSelectedLap] = useState<number | ''>('');

    const [telemetryData, setTelemetryData] = useState<Record<string, TelemetryData> | null>(null);
    const [analyzedDrivers, setAnalyzedDrivers] = useState<string[]>([]);
    const [circuitInfo, setCircuitInfo] = useState<CircuitCorner[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const loadSeasons = async () => {
            try {
                const data = await api.getSeasons();
                setSeasons(data);
            } catch (err) {
                setError(extractApiError(err, 'Failed to load seasons'));
            }
        };
        loadSeasons();
    }, []);

    const handleSeasonChange = async (yearValue: string) => {
        if (!yearValue) {
            setSelectedSeason(null);
            setEvents([]);
            setSessions([]);
            setSelectedEvent('');
            setSelectedSession('');
            setSelectedDrivers([]);
            setSelectedLap('');
            setDrivers([]);
            setAvailableLaps([]);
            setTelemetryData(null);
            setAnalyzedDrivers([]);
            setCircuitInfo([]);
            return;
        }
        const year = Number(yearValue);
        setSelectedSeason(year);
        setSelectedEvent('');
        setSelectedSession('');
        setSelectedDrivers([]);
        setSelectedLap('');
        setEvents([]);
        setSessions([]);
        setDrivers([]);
        setAvailableLaps([]);
        setTelemetryData(null);
        setAnalyzedDrivers([]);
        setCircuitInfo([]);
        setError(null);
        try {
            const data = await api.getEvents(year);
            setEvents(data);
        } catch (err) {
            setError(extractApiError(err, 'Failed to load events'));
        }
    };

    const handleEventChange = async (eventName: string) => {
        setSelectedEvent(eventName);
        setSelectedSession('');
        setSelectedDrivers([]);
        setSelectedLap('');
        setSessions([]);
        setDrivers([]);
        setAvailableLaps([]);
        setTelemetryData(null);
        setAnalyzedDrivers([]);
        setCircuitInfo([]);
        setError(null);
        if (selectedSeason && eventName) {
            try {
                const data = await api.getSessions(selectedSeason, eventName);
                setSessions(data);
            } catch (err) {
                setError(extractApiError(err, 'Failed to load sessions'));
            }
        }
    };

    const handleSessionChange = async (sessionName: string) => {
        setSelectedSession(sessionName);
        setSelectedDrivers([]);
        setSelectedLap('');
        setDrivers([]);
        setAvailableLaps([]);
        setTelemetryData(null);
        setAnalyzedDrivers([]);
        setCircuitInfo([]);
        setError(null);
        if (selectedSeason && selectedEvent && sessionName) {
            try {
                const data = await api.getDrivers(selectedSeason, selectedEvent, sessionName);
                setDrivers(data);
            } catch (err) {
                setError(extractApiError(err, 'Failed to load drivers'));
            }
        }
    };

    const toggleDriver = async (driverNumber: string) => {
        let newDrivers = [...selectedDrivers];
        if (newDrivers.includes(driverNumber)) {
            newDrivers = newDrivers.filter(d => d !== driverNumber);
        } else {
            if (newDrivers.length >= 2) {
                alert("You can only compare up to 2 drivers at a time.");
                return;
            }
            newDrivers.push(driverNumber);
        }
        setSelectedDrivers(newDrivers);

        // Fetch laps for the first selected driver to populate lap dropdown
        if (newDrivers.length > 0 && selectedSeason && selectedEvent && selectedSession) {
            try {
                const laps = await api.getLaps(selectedSeason, selectedEvent, selectedSession, newDrivers[0]);
                setAvailableLaps(laps);
                if (selectedLap !== '' && !laps.includes(selectedLap)) {
                    setSelectedLap('');
                }
            } catch (err) {
                console.error("Failed to load laps", err);
                setAvailableLaps([]);
                setSelectedLap('');
            }
        } else {
            setAvailableLaps([]);
            setSelectedLap('');
        }
    };

    const fetchTelemetry = async () => {
        if (!selectedSeason || !selectedEvent || !selectedSession || selectedDrivers.length === 0) return;

        setLoading(true);
        setError(null);
        try {
            const lap = selectedLap === '' ? undefined : Number(selectedLap);
            const data = await api.getTelemetry(selectedSeason, selectedEvent, selectedSession, selectedDrivers, lap);
            setTelemetryData(data.telemetry);
            setAnalyzedDrivers(selectedDrivers.filter((d) => Boolean(data.telemetry[d])));
            setCircuitInfo(data.circuit_info || []);
        } catch (err) {
            console.error("Error fetching telemetry:", err);
            setError(extractApiError(err, 'Failed to load telemetry data'));
        } finally {
            setLoading(false);
        }
    };

    const chartData = useMemo(
        () => buildAlignedChartData(telemetryData, analyzedDrivers, 10),
        [telemetryData, analyzedDrivers]
    );
    const colors = ['#ef4444', '#3b82f6']; // Red, Blue

    const getDriverLabel = (driverNumber: string) => {
        const driver = drivers.find(d => d.DriverNumber === driverNumber);
        return driver ? `${driver.DriverNumber} (${driver.Abbreviation})` : `Driver ${driverNumber}`;
    };

    const renderChart = (title: string, dataKeySuffix: string, unit: string) => (
        <div className="bg-surface-container p-6 rounded-lg border border-outline-variant mb-6">
            <h2 className="text-2xl font-bold mb-4">{title}</h2>
            <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis
                            dataKey="distance"
                            type="number"
                            domain={['auto', 'auto']}
                            label={{ value: 'Distance (m)', position: 'insideBottomRight', offset: -5 }}
                            tickCount={10}
                        />
                        <YAxis label={{ value: unit, angle: -90, position: 'insideLeft' }} />
                        <Tooltip labelFormatter={(value) => `Distance: ${Number(value).toFixed(0)}m`} />
                        <Legend />

                        {/* Render Corner Markers */}
                        {circuitInfo.map((corner, index) => (
                            <ReferenceLine
                                key={index}
                                x={corner.Distance}
                                stroke="#d1d5db"
                                strokeDasharray="3 3"
                            >
                                <Label value={`T${corner.Number}`} position="insideTop" offset={10} fontSize={10} fill="#6b7280" />
                            </ReferenceLine>
                        ))}

                        {analyzedDrivers.map((drv, index) => (
                            <Line
                                key={drv}
                                type="monotone"
                                dataKey={`${drv}_${dataKeySuffix}`}
                                stroke={colors[index % colors.length]}
                                name={getDriverLabel(drv)}
                                dot={false}
                                isAnimationActive={false}
                            />
                        ))}
                    </LineChart>
                </ResponsiveContainer>
            </div>
        </div>
    );

    return (
        <div className="container mx-auto p-6 space-y-8">
            <div className="bg-surface-container p-6 rounded-lg border border-outline-variant">
                <h1 className="text-3xl font-bold mb-6 text-on-surface">Telemetry Analysis</h1>

                {error && (
                    <div className="bg-error-container border border-error text-on-error-container px-4 py-3 rounded mb-4">
                        {error}
                    </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
                    <select
                        className="p-2 bg-surface-container-lowest border border-outline-variant rounded focus:outline-none focus:ring-2 focus:ring-primary text-on-surface"
                        value={selectedSeason || ''}
                        onChange={(e) => handleSeasonChange(e.target.value)}
                    >
                        <option value="">Select Season</option>
                        {seasons.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>

                    <select
                        className="p-2 bg-surface-container-lowest border border-outline-variant rounded focus:outline-none focus:ring-2 focus:ring-primary text-on-surface"
                        value={selectedEvent}
                        onChange={(e) => handleEventChange(e.target.value)}
                        disabled={!selectedSeason}
                    >
                        <option value="">Select Event</option>
                        {events.map(e => <option key={e.EventName} value={e.EventName}>{e.EventName}</option>)}
                    </select>

                    <select
                        className="p-2 bg-surface-container-lowest border border-outline-variant rounded focus:outline-none focus:ring-2 focus:ring-primary text-on-surface"
                        value={selectedSession}
                        onChange={(e) => handleSessionChange(e.target.value)}
                        disabled={!selectedEvent}
                    >
                        <option value="">Select Session</option>
                        {sessions.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>

                    <select
                        className="p-2 bg-surface-container-lowest border border-outline-variant rounded focus:outline-none focus:ring-2 focus:ring-primary text-on-surface"
                        value={selectedLap}
                        onChange={(e) => setSelectedLap(e.target.value === '' ? '' : Number(e.target.value))}
                        disabled={availableLaps.length === 0}
                    >
                        <option value="">Fastest Lap (Default)</option>
                        {availableLaps.map(l => <option key={l} value={l}>Lap {l}</option>)}
                    </select>
                </div>

                {drivers.length > 0 && (
                    <div className="mb-6">
                        <h3 className="text-lg font-semibold mb-2">Select Drivers (Max 2)</h3>
                        <div className="flex flex-wrap gap-2">
                            {drivers.map(driver => (
                                <button
                                    key={driver.DriverNumber}
                                    onClick={() => toggleDriver(driver.DriverNumber)}
                                    className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${selectedDrivers.includes(driver.DriverNumber)
                                        ? 'bg-primary text-on-primary'
                                        : 'bg-surface-container-highest text-on-surface hover:bg-surface-bright'
                                        }`}
                                >
                                    {driver.BroadcastName} ({driver.Abbreviation})
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                <button
                    onClick={fetchTelemetry}
                    disabled={selectedDrivers.length === 0 || loading}
                    className="bg-primary text-on-primary px-6 py-3 rounded-lg font-semibold hover:bg-primary-container disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {loading ? 'Loading Telemetry...' : 'Analyze Telemetry'}
                </button>
            </div>

            {telemetryData && analyzedDrivers.length > 0 && (
                <div className="space-y-6">
                    {renderChart("Speed Comparison", "Speed", "km/h")}
                    {renderChart("Throttle Comparison", "Throttle", "%")}
                    {renderChart("Gear Comparison", "nGear", "Gear")}
                    {renderChart("RPM Comparison", "RPM", "RPM")}
                </div>
            )}
        </div>
    );
};

export default Telemetry;
