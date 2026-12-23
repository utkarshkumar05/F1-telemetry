import { useState, useEffect } from 'react';
import { api } from '../services/api';
import type { Event, Driver, TelemetryData } from '../services/api';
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
    const [circuitInfo, setCircuitInfo] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        loadSeasons();
    }, []);

    const loadSeasons = async () => {
        try {
            const data = await api.getSeasons();
            setSeasons(data);
        } catch (err) {
            setError('Failed to load seasons');
        }
    };

    const handleSeasonChange = async (year: number) => {
        setSelectedSeason(year);
        setSelectedEvent('');
        setSelectedSession('');
        setSelectedDrivers([]);
        setSelectedLap('');
        setDrivers([]);
        setAvailableLaps([]);
        setTelemetryData(null);
        setCircuitInfo([]);
        try {
            const data = await api.getEvents(year);
            setEvents(data);
        } catch (err) {
            setError('Failed to load events');
        }
    };

    const handleEventChange = async (eventName: string) => {
        setSelectedEvent(eventName);
        setSelectedSession('');
        setSelectedDrivers([]);
        setSelectedLap('');
        setDrivers([]);
        setAvailableLaps([]);
        setTelemetryData(null);
        setCircuitInfo([]);
        if (selectedSeason) {
            try {
                const data = await api.getSessions(selectedSeason, eventName);
                setSessions(data);
            } catch (err) {
                setError('Failed to load sessions');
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
        setCircuitInfo([]);
        if (selectedSeason && selectedEvent) {
            try {
                const data = await api.getDrivers(selectedSeason, selectedEvent, sessionName);
                setDrivers(data);
            } catch (err) {
                setError('Failed to load drivers');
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
                // Just use the first driver to get available laps for the session
                const laps = await api.getLaps(selectedSeason, selectedEvent, selectedSession, newDrivers[0]);
                setAvailableLaps(laps);
                if (selectedLap !== '' && !laps.includes(selectedLap)) {
                    setSelectedLap('');
                }
            } catch (err) {
                console.error("Failed to load laps", err);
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
            console.log("Received Telemetry Data:", data);
            setTelemetryData(data.telemetry);
            setCircuitInfo(data.circuit_info || []);
        } catch (err) {
            console.error("Error fetching telemetry:", err);
            setError('Failed to load telemetry data');
        } finally {
            setLoading(false);
        }
    };

    // Transform data for Recharts
    const getChartData = () => {
        if (!telemetryData || selectedDrivers.length === 0) {
            console.log("No telemetry data or no drivers selected");
            return [];
        }

        const baseDriver = selectedDrivers[0];
        const baseData = telemetryData[baseDriver];

        if (!baseData) {
            console.log(`No data for base driver ${baseDriver}`);
            return [];
        }

        // Use Distance instead of Time for X-axis mapping
        const data = baseData.Distance.map((dist, index) => {
            const point: any = { distance: dist };
            selectedDrivers.forEach(drv => {
                if (telemetryData[drv]) {
                    // Safety checks for array bounds
                    point[`${drv}_Speed`] = telemetryData[drv].Speed?.[index];
                    point[`${drv}_Throttle`] = telemetryData[drv].Throttle?.[index];
                    point[`${drv}_nGear`] = telemetryData[drv].nGear?.[index];
                    point[`${drv}_RPM`] = telemetryData[drv].RPM?.[index];
                }
            });
            return point;
        });
        console.log("Generated Chart Data (first 5 points):", data.slice(0, 5));
        return data;
    };

    const chartData = getChartData();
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

                        {selectedDrivers.map((drv, index) => (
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
                        onChange={(e) => handleSeasonChange(Number(e.target.value))}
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

            {telemetryData && (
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
