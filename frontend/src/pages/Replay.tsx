import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { api } from '../services/api';
import type { CircuitCorner, Driver, Event, TelemetryData, TrackOutline } from '../services/api';
import { useLapReplay } from '../hooks/useLapReplay';
import TrackMap from '../components/TrackMap';
import PlaybackControls from '../components/PlaybackControls';
import DriverHud from '../components/DriverHud';

type LapSelection = number | 'race' | 'fastest';

const FALLBACK_COLORS = ['#ef4444', '#3b82f6'];

function normalizeHexColor(raw: string | undefined, fallback: string): string {
    if (!raw) return fallback;
    const trimmed = raw.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(trimmed) || trimmed === '000000') {
        return fallback;
    }
    return `#${trimmed}`;
}

function extractApiError(err: unknown, fallback: string): string {
    if (axios.isAxiosError(err)) {
        const detail = err.response?.data?.detail;
        if (typeof detail === 'string' && detail.trim()) {
            return detail;
        }
    }
    return fallback;
}

const Replay = () => {
    const [seasons, setSeasons] = useState<number[]>([]);
    const [events, setEvents] = useState<Event[]>([]);
    const [sessions, setSessions] = useState<string[]>([]);
    const [drivers, setDrivers] = useState<Driver[]>([]);
    const [availableLaps, setAvailableLaps] = useState<number[]>([]);

    const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
    const [selectedEvent, setSelectedEvent] = useState<string>('');
    const [selectedSession, setSelectedSession] = useState<string>('');
    const [selectedDrivers, setSelectedDrivers] = useState<string[]>([]);
    const [selectedLap, setSelectedLap] = useState<LapSelection>(1);

    const [telemetryData, setTelemetryData] = useState<Record<string, TelemetryData> | null>(null);
    const [analyzedDrivers, setAnalyzedDrivers] = useState<string[]>([]);
    const [circuitInfo, setCircuitInfo] = useState<CircuitCorner[]>([]);
    const [circuitRotation, setCircuitRotation] = useState<number>(0);
    const [trackOutline, setTrackOutline] = useState<TrackOutline | null>(null);
    const [analyzedMode, setAnalyzedMode] = useState<LapSelection>(1);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const maxDuration = useMemo(() => {
        if (!telemetryData || analyzedDrivers.length === 0) return 0;
        let maxT = 0;
        for (const drv of analyzedDrivers) {
            const times = telemetryData[drv]?.Time;
            if (times && times.length > 0) {
                maxT = Math.max(maxT, times[times.length - 1]);
            }
        }
        return maxT;
    }, [telemetryData, analyzedDrivers]);

    const replay = useLapReplay({
        duration: maxDuration,
    });

    const clearAnalysis = () => {
        setTelemetryData(null);
        setAnalyzedDrivers([]);
        setCircuitInfo([]);
        setCircuitRotation(0);
        setTrackOutline(null);
        replay.reset();
    };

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
            setSelectedLap(1);
            setDrivers([]);
            setAvailableLaps([]);
            clearAnalysis();
            return;
        }
        const year = Number(yearValue);
        setSelectedSeason(year);
        setSelectedEvent('');
        setSelectedSession('');
        setSelectedDrivers([]);
        setSelectedLap(1);
        setEvents([]);
        setSessions([]);
        setDrivers([]);
        setAvailableLaps([]);
        setError(null);
        clearAnalysis();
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
        setSelectedLap(1);
        setSessions([]);
        setDrivers([]);
        setAvailableLaps([]);
        setError(null);
        clearAnalysis();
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
        setSelectedLap(1);
        setDrivers([]);
        setAvailableLaps([]);
        setError(null);
        clearAnalysis();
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
            newDrivers = newDrivers.filter((d) => d !== driverNumber);
        } else {
            if (newDrivers.length >= 2) {
                alert('You can only compare up to 2 drivers at a time.');
                return;
            }
            newDrivers.push(driverNumber);
        }
        setSelectedDrivers(newDrivers);

        if (newDrivers.length > 0 && selectedSeason && selectedEvent && selectedSession) {
            try {
                const laps = await api.getLaps(selectedSeason, selectedEvent, selectedSession, newDrivers[0]);
                setAvailableLaps(laps);
                const defaultLap = laps.includes(1) ? 1 : (laps[0] ?? 1);
                if (typeof selectedLap === 'number' && !laps.includes(selectedLap)) {
                    setSelectedLap(defaultLap);
                }
            } catch (err) {
                console.error('Failed to load laps', err);
                setAvailableLaps([]);
                setSelectedLap(1);
            }
        } else {
            setAvailableLaps([]);
            setSelectedLap(1);
        }
    };

    const fetchReplay = async () => {
        if (!selectedSeason || !selectedEvent || !selectedSession || selectedDrivers.length === 0) return;

        setLoading(true);
        setError(null);
        try {
            const isFullRace = selectedLap === 'race';
            const lapNum = typeof selectedLap === 'number' ? selectedLap : undefined;
            const data = await api.getTelemetry(
                selectedSeason,
                selectedEvent,
                selectedSession,
                selectedDrivers,
                lapNum,
                isFullRace
            );
            const presentDrivers = selectedDrivers.filter((d) => Boolean(data.telemetry[d]));
            const missingDrivers = selectedDrivers.filter((d) => !data.telemetry[d]);
            setTelemetryData(data.telemetry);
            setAnalyzedDrivers(presentDrivers);
            setCircuitInfo(data.circuit_info || []);
            setCircuitRotation(data.circuit_rotation ?? 0);
            setTrackOutline(data.track_outline ?? null);
            setAnalyzedMode(selectedLap);
            if (missingDrivers.length > 0) {
                setError(`Telemetry unavailable for driver(s): ${missingDrivers.map((d) => `#${d}`).join(', ')} on the selected lap.`);
            }
            replay.reset();
            if (!isFullRace && replay.speed > 4) {
                replay.setSpeed(1);
            }
        } catch (err) {
            console.error('Error fetching replay data:', err);
            setError(extractApiError(err, 'Failed to load telemetry replay data'));
        } finally {
            setLoading(false);
        }
    };

    const driverColors = useMemo(() => {
        const map: Record<string, string> = {};
        analyzedDrivers.forEach((drv, idx) => {
            const telColor = telemetryData?.[drv]?.TeamColor;
            const listColor = drivers.find((d) => d.DriverNumber === drv)?.TeamColor;
            map[drv] = normalizeHexColor(telColor || listColor, FALLBACK_COLORS[idx % FALLBACK_COLORS.length]);
        });
        return map;
    }, [analyzedDrivers, telemetryData, drivers]);

    const driverLabels = useMemo(() => {
        const map: Record<string, string> = {};
        for (const drv of analyzedDrivers) {
            const abbr =
                telemetryData?.[drv]?.Abbreviation ||
                drivers.find((d) => d.DriverNumber === drv)?.Abbreviation;
            map[drv] = abbr || drv;
        }
        return map;
    }, [analyzedDrivers, telemetryData, drivers]);

    const handleLapSelectChange = (value: string) => {
        if (value === 'race') {
            setSelectedLap('race');
        } else if (value === 'fastest') {
            setSelectedLap('fastest');
        } else {
            setSelectedLap(Number(value));
        }
    };

    return (
        <div className="container mx-auto p-6 space-y-8">
            <div className="bg-surface-container p-6 rounded-lg border border-outline-variant">
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-6">
                    <h1 className="text-3xl font-bold text-on-surface">2D Lap & Race Replay</h1>
                    <span className="text-xs text-on-surface-variant">
                        2023+ sessions powered by OpenF1 · Pre-2023 requires cached FastF1 data
                    </span>
                </div>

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
                        {seasons.map((s) => (
                            <option key={s} value={s}>
                                {s}
                            </option>
                        ))}
                    </select>

                    <select
                        className="p-2 bg-surface-container-lowest border border-outline-variant rounded focus:outline-none focus:ring-2 focus:ring-primary text-on-surface"
                        value={selectedEvent}
                        onChange={(e) => handleEventChange(e.target.value)}
                        disabled={!selectedSeason}
                    >
                        <option value="">Select Event</option>
                        {events.map((e) => (
                            <option key={e.EventName} value={e.EventName}>
                                {e.EventName}
                            </option>
                        ))}
                    </select>

                    <select
                        className="p-2 bg-surface-container-lowest border border-outline-variant rounded focus:outline-none focus:ring-2 focus:ring-primary text-on-surface"
                        value={selectedSession}
                        onChange={(e) => handleSessionChange(e.target.value)}
                        disabled={!selectedEvent}
                    >
                        <option value="">Select Session</option>
                        {sessions.map((s) => (
                            <option key={s} value={s}>
                                {s}
                            </option>
                        ))}
                    </select>

                    <select
                        className="p-2 bg-surface-container-lowest border border-outline-variant rounded focus:outline-none focus:ring-2 focus:ring-primary text-on-surface"
                        value={selectedLap}
                        onChange={(e) => handleLapSelectChange(e.target.value)}
                        disabled={availableLaps.length === 0}
                    >
                        {availableLaps.map((l) => (
                            <option key={l} value={l}>
                                Lap {l}{l === 1 ? ' (Default)' : ''}
                            </option>
                        ))}
                        <option value="race">Full Race / Session (All Laps)</option>
                        <option value="fastest">Fastest Lap</option>
                    </select>
                </div>

                {drivers.length > 0 && (
                    <div className="mb-6">
                        <h3 className="text-lg font-semibold mb-2">Select Drivers (Max 2)</h3>
                        <div className="flex flex-wrap gap-2">
                            {drivers.map((driver) => (
                                <button
                                    key={driver.DriverNumber}
                                    onClick={() => toggleDriver(driver.DriverNumber)}
                                    className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                                        selectedDrivers.includes(driver.DriverNumber)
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
                    onClick={fetchReplay}
                    disabled={selectedDrivers.length === 0 || loading}
                    className="bg-primary text-on-primary px-6 py-3 rounded-lg font-semibold hover:bg-primary-container disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {loading
                        ? selectedLap === 'race'
                            ? 'Loading Full Race Replay...'
                            : 'Loading Replay...'
                        : selectedLap === 'race'
                            ? 'Load Full Race Replay'
                            : 'Load 2D Replay'}
                </button>
            </div>

            {telemetryData && analyzedDrivers.length > 0 && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-7 space-y-4">
                        <TrackMap
                            trackOutline={trackOutline}
                            circuitInfo={circuitInfo}
                            circuitRotation={circuitRotation}
                            telemetryData={telemetryData}
                            driverIds={analyzedDrivers}
                            driverColors={driverColors}
                            driverLabels={driverLabels}
                            timeRef={replay.timeRef}
                            displayTime={replay.displayTime}
                            subscribe={replay.subscribe}
                        />
                        <PlaybackControls
                            playing={replay.playing}
                            speed={replay.speed}
                            loop={replay.loop}
                            displayTime={replay.displayTime}
                            duration={maxDuration}
                            onTogglePlay={replay.togglePlay}
                            onRestart={replay.restart}
                            onSeek={replay.seek}
                            onSpeedChange={replay.setSpeed}
                            onLoopChange={replay.setLoop}
                        />
                    </div>

                    <div className="lg:col-span-5">
                        <DriverHud
                            driverIds={analyzedDrivers}
                            telemetryData={telemetryData}
                            driverColors={driverColors}
                            driverLabels={driverLabels}
                            displayTime={replay.displayTime}
                            isSharedRaceLap={typeof analyzedMode === 'number'}
                            isFullRace={analyzedMode === 'race'}
                        />
                    </div>
                </div>
            )}
        </div>
    );
};

export default Replay;
