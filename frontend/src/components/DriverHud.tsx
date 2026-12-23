import type { TelemetryData } from '../services/api';
import { formatLapTime, getActiveLapInfo, isDrsOpen, sampleTelemetryAtTime } from '../lib/replay';

interface DriverHudProps {
    driverIds: string[];
    telemetryData: Record<string, TelemetryData>;
    driverColors: Record<string, string>;
    driverLabels: Record<string, string>;
    displayTime: number;
    isSharedRaceLap: boolean;
    isFullRace: boolean;
}

const DriverHud = ({
    driverIds,
    telemetryData,
    driverColors,
    driverLabels,
    displayTime,
    isSharedRaceLap,
    isFullRace,
}: DriverHudProps) => {
    const primaryData = driverIds[0] ? telemetryData[driverIds[0]] : undefined;
    const primaryLapTime = primaryData?.LapTimeSeconds;

    return (
        <div className="space-y-4">
            {driverIds.length === 2 && (
                <div className="text-xs text-on-surface-variant bg-surface-container-low border border-outline-variant rounded px-3 py-2">
                    {isFullRace
                        ? 'Both drivers aligned at race start (live race progression).'
                        : isSharedRaceLap
                            ? 'Both drivers aligned at lap start (normalised lap comparison, not live on-track gap).'
                            : 'Fastest laps aligned at lap start.'}
                </div>
            )}

            {driverIds.map((drv, idx) => {
                const data = telemetryData[drv];
                if (!data) return null;

                const sample = sampleTelemetryAtTime(data, displayTime);
                const { lap: activeLap, compound: activeCompound } = getActiveLapInfo(data, displayTime);
                const drsOpen = sample ? isDrsOpen(sample.drs) : null;
                const color = driverColors[drv];
                const code = data.Abbreviation || driverLabels[drv] || drv;

                const lapSec = data.LapTimeSeconds ?? (data.Time.length > 0 ? data.Time[data.Time.length - 1] : null);
                const delta =
                    idx === 1 && primaryLapTime != null && lapSec != null
                        ? lapSec - primaryLapTime
                        : null;

                return (
                    <div
                        key={drv}
                        className="bg-surface-container border border-outline-variant rounded-lg p-4 space-y-3"
                        style={{ borderLeftWidth: 4, borderLeftColor: color }}
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <span className="text-lg font-bold text-on-surface">
                                    #{drv} {code}
                                </span>
                                {activeLap != null && (
                                    <span className="text-xs px-2 py-0.5 rounded bg-surface-container-highest text-on-surface-variant">
                                        {isFullRace && data.TotalLaps ? `Lap ${activeLap} / ${data.TotalLaps}` : `Lap ${activeLap}`}
                                    </span>
                                )}
                                {activeCompound && (
                                    <span className="text-xs px-2 py-0.5 rounded bg-surface-container-highest text-on-surface font-medium">
                                        {activeCompound}
                                    </span>
                                )}
                                {data.IsPitInLap && (
                                    <span className="text-xs px-2 py-0.5 rounded bg-error-container text-on-error-container font-medium">
                                        Pit In
                                    </span>
                                )}
                                {data.IsPitOutLap && (
                                    <span className="text-xs px-2 py-0.5 rounded bg-error-container text-on-error-container font-medium">
                                        Pit Out
                                    </span>
                                )}
                            </div>

                            <div className="text-right font-mono text-sm">
                                <span className="text-on-surface font-semibold">{formatLapTime(lapSec)}</span>
                                {delta !== null && (
                                    <span
                                        className={`ml-2 text-xs ${
                                            delta <= 0 ? 'text-tertiary' : 'text-error'
                                        }`}
                                    >
                                        {delta >= 0 ? `+${delta.toFixed(3)}s` : `${delta.toFixed(3)}s`}
                                    </span>
                                )}
                            </div>
                        </div>

                        <div className="grid grid-cols-3 gap-3 items-center">
                            <div>
                                <div className="text-[11px] uppercase text-on-surface-variant">Speed</div>
                                <div className="text-2xl font-bold font-mono text-on-surface">
                                    {sample ? Math.round(sample.speed) : 0}{' '}
                                    <span className="text-xs font-normal text-on-surface-variant">km/h</span>
                                </div>
                            </div>

                            <div>
                                <div className="text-[11px] uppercase text-on-surface-variant">Gear / RPM</div>
                                <div className="text-lg font-bold font-mono text-on-surface">
                                    G{sample?.nGear ?? 0}{' '}
                                    <span className="text-xs font-normal text-on-surface-variant">
                                        · {sample ? sample.rpm.toLocaleString() : 0}
                                    </span>
                                </div>
                            </div>

                            <div>
                                <div className="text-[11px] uppercase text-on-surface-variant">Distance</div>
                                <div className="text-lg font-semibold font-mono text-on-surface">
                                    {sample ? Math.round(sample.distance) : 0} m
                                </div>
                            </div>
                        </div>

                        <div className="space-y-3">
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-xs">
                                    <span className="text-on-surface-variant">Throttle</span>
                                    <span className="font-mono text-on-surface">
                                        {sample ? Math.round(sample.throttle) : 0}%
                                    </span>
                                </div>
                                <div className="w-full h-2.5 bg-surface-container-lowest rounded overflow-hidden">
                                    <div
                                        className="h-full bg-tertiary transition-none"
                                        style={{ width: `${sample ? Math.round(sample.throttle) : 0}%` }}
                                    />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-xs">
                                    <span className="text-on-surface-variant">Brake</span>
                                    <span className="font-mono text-on-surface">
                                        {sample ? Math.round(sample.brake) : 0}%
                                    </span>
                                </div>
                                <div className="w-full h-2.5 bg-surface-container-lowest rounded overflow-hidden">
                                    <div
                                        className="h-full bg-error transition-none"
                                        style={{ width: `${sample ? Math.round(sample.brake) : 0}%` }}
                                    />
                                </div>
                            </div>
                        </div>

                        {(drsOpen !== null || (isFullRace && sample && sample.x === null)) && (
                            <div className="flex items-center gap-2 pt-1">
                                {isFullRace && sample && sample.x === null && (
                                    <span className="text-xs px-2.5 py-1 rounded font-medium bg-surface-container-highest text-on-surface-variant">
                                        {displayTime < (data.Time[0] ?? 0)
                                            ? 'In Garage (Not Started)'
                                            : displayTime > (data.Time[data.Time.length - 1] ?? 0)
                                                ? 'Finished / Retired'
                                                : 'In Garage'}
                                    </span>
                                )}
                                {drsOpen !== null && (
                                    <span
                                        className={`text-xs px-2.5 py-1 rounded font-semibold ${
                                            drsOpen
                                                ? 'bg-tertiary text-on-tertiary'
                                                : 'bg-surface-container-highest text-on-surface-variant'
                                        }`}
                                    >
                                        DRS {drsOpen ? 'OPEN' : 'OFF'}
                                    </span>
                                )}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
};

export default DriverHud;
