import { useEffect, useMemo, useRef } from 'react';
import type { CircuitCorner, TelemetryData, TrackOutline } from '../services/api';
import { createTrackProjection, findBracketIndex, sampleTelemetryAtTime } from '../lib/replay';

interface TrackMapProps {
    trackOutline: TrackOutline | null | undefined;
    circuitInfo: CircuitCorner[];
    circuitRotation: number;
    telemetryData: Record<string, TelemetryData>;
    driverIds: string[];
    driverColors: Record<string, string>;
    driverLabels: Record<string, string>;
    timeRef: React.MutableRefObject<number>;
    displayTime: number;
    subscribe: (cb: (time: number) => void) => () => void;
}

function buildTrailPath(
    data: TelemetryData,
    elapsed: number,
    transform: (x: number, y: number) => { x: number; y: number },
    windowSeconds = 2.5
): string {
    if (!data.X || !data.Y || !data.Time || data.Time.length === 0) return '';
    if (data.IsFullRace && (elapsed < data.Time[0] - 0.5 || elapsed > data.Time[data.Time.length - 1] + 2.0)) {
        return '';
    }

    const startSec = Math.max(0, elapsed - windowSeconds);
    const startIdx = findBracketIndex(data.Time, startSec);
    const cmds: string[] = [];
    let needMove = true;

    for (let i = startIdx; i < data.Time.length; i++) {
        const t = data.Time[i];
        if (t < startSec) continue;
        if (t > elapsed) break;
        const rawX = data.X[i];
        const rawY = data.Y[i];
        if (rawX == null || rawY == null || !Number.isFinite(rawX) || !Number.isFinite(rawY)) {
            needMove = true;
            continue;
        }
        const p = transform(rawX, rawY);
        cmds.push(`${needMove ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`);
        needMove = false;
    }

    const head = sampleTelemetryAtTime(data, elapsed);
    if (head && head.x !== null && head.y !== null) {
        const hp = transform(head.x, head.y);
        cmds.push(`${needMove ? 'M' : 'L'}${hp.x.toFixed(1)},${hp.y.toFixed(1)}`);
    }

    return cmds.length >= 2 ? cmds.join(' ') : '';
}

function resolveOutline(
    trackOutline: TrackOutline | null | undefined,
    driverIds: string[],
    telemetryData: Record<string, TelemetryData>
): TrackOutline | null {
    if (trackOutline && trackOutline.X.length > 1 && trackOutline.Y.length > 1) {
        return trackOutline;
    }
    for (const id of driverIds) {
        const d = telemetryData[id];
        if (d && d.X && d.Y) {
            const cleanX: number[] = [];
            const cleanY: number[] = [];
            const len = Math.min(d.X.length, d.Y.length);
            for (let i = 0; i < len; i++) {
                const xv = d.X[i];
                const yv = d.Y[i];
                if (xv != null && yv != null && Number.isFinite(xv) && Number.isFinite(yv)) {
                    cleanX.push(xv);
                    cleanY.push(yv);
                }
            }
            if (cleanX.length > 1) {
                return { X: cleanX, Y: cleanY };
            }
        }
    }
    return null;
}

const TrackMap = ({
    trackOutline,
    circuitInfo,
    circuitRotation,
    telemetryData,
    driverIds,
    driverColors,
    driverLabels,
    timeRef,
    displayTime,
    subscribe,
}: TrackMapProps) => {
    const markerGroupRefs = useRef<Record<string, SVGGElement | null>>({});
    const trailPathRefs = useRef<Record<string, SVGPathElement | null>>({});

    const hasDriverXY = driverIds.some((id) =>
        telemetryData[id]?.X?.some((v) => v != null && Number.isFinite(v))
    );

    const projection = useMemo(() => {
        const effectiveOutline = resolveOutline(trackOutline, driverIds, telemetryData);
        if (!effectiveOutline) return null;
        return createTrackProjection(effectiveOutline.X, effectiveOutline.Y, circuitRotation, 640, 420, 40);
    }, [trackOutline, driverIds, telemetryData, circuitRotation]);

    // Project corners once when projection changes
    const projectedCorners = useMemo(() => {
        if (!projection) return [];
        return circuitInfo
            .filter((c) => c.X != null && c.Y != null)
            .map((c) => {
                const base = projection.transform(c.X!, c.Y!);
                const angleRad = (((c.Angle ?? 0) - circuitRotation) * Math.PI) / 180;
                const labelOffset = 15;
                return {
                    label: `T${c.Number}${c.Letter || ''}`,
                    cx: base.x,
                    cy: base.y,
                    lx: base.x + Math.cos(angleRad) * labelOffset,
                    ly: base.y - Math.sin(angleRad) * labelOffset,
                };
            });
    }, [projection, circuitInfo, circuitRotation]);

    // Update SVG dot positions & trails directly via DOM refs at 60fps
    useEffect(() => {
        if (!projection) return;

        const updatePositions = (t: number) => {
            for (const drv of driverIds) {
                const data = telemetryData[drv];
                const grp = markerGroupRefs.current[drv];
                const trail = trailPathRefs.current[drv];
                if (!data || !grp) continue;

                const sample = sampleTelemetryAtTime(data, t);
                if (sample && sample.x !== null && sample.y !== null) {
                    const pos = projection.transform(sample.x, sample.y);
                    grp.setAttribute('transform', `translate(${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})`);
                    grp.style.opacity = '1';
                } else {
                    grp.style.opacity = '0';
                }

                if (trail) {
                    trail.setAttribute('d', buildTrailPath(data, t, projection.transform));
                }
            }
        };

        updatePositions(timeRef.current);
        return subscribe(updatePositions);
    }, [projection, driverIds, telemetryData, timeRef, subscribe]);

    // Also sync on manual scrub/displayTime updates while paused
    useEffect(() => {
        if (!projection) return;
        for (const drv of driverIds) {
            const data = telemetryData[drv];
            const grp = markerGroupRefs.current[drv];
            const trail = trailPathRefs.current[drv];
            if (!data || !grp) continue;
            const sample = sampleTelemetryAtTime(data, displayTime);
            if (sample && sample.x !== null && sample.y !== null) {
                const pos = projection.transform(sample.x, sample.y);
                grp.setAttribute('transform', `translate(${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})`);
                grp.style.opacity = '1';
            } else {
                grp.style.opacity = '0';
            }
            if (trail) {
                trail.setAttribute('d', buildTrailPath(data, displayTime, projection.transform));
            }
        }
    }, [displayTime, projection, driverIds, telemetryData]);

    if (!projection || !hasDriverXY) {
        return (
            <div className="bg-surface-container border border-outline-variant rounded-lg p-6 flex items-center justify-center min-h-[260px] text-on-surface-variant text-sm">
                Track map unavailable for this session — telemetry charts are shown below.
            </div>
        );
    }

    const sameColorTeammates =
        driverIds.length === 2 &&
        driverColors[driverIds[0]]?.toLowerCase() === driverColors[driverIds[1]]?.toLowerCase();

    return (
        <div className="bg-surface-container border border-outline-variant rounded-lg p-4">
            <div className="flex items-center justify-between mb-2">
                <h2 className="text-lg font-semibold text-on-surface">Circuit Track Map</h2>
                <span className="text-xs text-on-surface-variant">
                    {projectedCorners.length > 0 ? `${projectedCorners.length} corners` : 'Derived track outline'}
                </span>
            </div>

            <svg
                viewBox={projection.viewBox}
                className="w-full h-[320px] md:h-[380px] select-none"
                role="img"
                aria-label="2D Circuit Track Map"
            >
                {/* Outer road bed */}
                <path
                    d={projection.outlinePath}
                    fill="none"
                    stroke="#27272a"
                    strokeWidth={12}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                />
                {/* Inner racing surface */}
                <path
                    d={projection.outlinePath}
                    fill="none"
                    stroke="#52525b"
                    strokeWidth={4}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                />

                {/* Start / Finish marker */}
                {projection.startPoint && (
                    <g>
                        <circle
                            cx={projection.startPoint.x}
                            cy={projection.startPoint.y}
                            r={5}
                            fill="#fafafa"
                            stroke="#09090b"
                            strokeWidth={1.5}
                        />
                        <text
                            x={projection.startPoint.x + 8}
                            y={projection.startPoint.y - 6}
                            fontSize={10}
                            fontWeight={600}
                            fill="#a1a1aa"
                        >
                            S/F
                        </text>
                    </g>
                )}

                {/* Corner Labels */}
                {projectedCorners.map((c, idx) => (
                    <g key={idx}>
                        <circle cx={c.cx} cy={c.cy} r={2} fill="#71717a" />
                        <text
                            x={c.lx}
                            y={c.ly}
                            fontSize={10}
                            fill="#a1a1aa"
                            textAnchor="middle"
                            dominantBaseline="central"
                        >
                            {c.label}
                        </text>
                    </g>
                ))}

                {/* Driver trails */}
                {driverIds.map((drv, idx) => (
                    <path
                        key={`trail-${drv}`}
                        ref={(el) => {
                            trailPathRefs.current[drv] = el;
                        }}
                        d=""
                        fill="none"
                        stroke={driverColors[drv]}
                        strokeWidth={3.5}
                        strokeOpacity={0.75}
                        strokeLinecap="round"
                        strokeDasharray={sameColorTeammates && idx === 1 ? '6 4' : undefined}
                    />
                ))}

                {/* Driver dots + code labels */}
                {driverIds.map((drv, idx) => {
                    const color = driverColors[drv];
                    const code = driverLabels[drv] || drv;
                    const isSecondTeammate = sameColorTeammates && idx === 1;
                    return (
                        <g
                            key={`marker-${drv}`}
                            ref={(el) => {
                                markerGroupRefs.current[drv] = el;
                            }}
                            style={{ opacity: 0 }}
                        >
                            <circle
                                r={7}
                                fill={color}
                                stroke={isSecondTeammate ? '#09090b' : '#fafafa'}
                                strokeWidth={2.2}
                            />
                            <rect
                                x={10}
                                y={-10}
                                width={Math.max(28, code.length * 8 + 8)}
                                height={18}
                                rx={4}
                                fill="#09090b"
                                fillOpacity={0.85}
                                stroke={color}
                                strokeWidth={1}
                            />
                            <text
                                x={14}
                                y={0}
                                fontSize={10}
                                fontWeight={700}
                                fill="#fafafa"
                                dominantBaseline="central"
                            >
                                {code}
                            </text>
                        </g>
                    );
                })}
            </svg>
        </div>
    );
};

export default TrackMap;
