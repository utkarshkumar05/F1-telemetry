import type { TelemetryData } from '../services/api.ts';

export interface Point2D {
    x: number;
    y: number;
}

export interface TrackProjection {
    viewBox: string;
    width: number;
    height: number;
    outlinePath: string;
    startPoint: Point2D | null;
    transform: (x: number, y: number) => Point2D;
}

export interface InterpolatedSample {
    time: number;
    distance: number;
    speed: number;
    throttle: number;
    brake: number;
    nGear: number;
    rpm: number;
    x: number | null;
    y: number | null;
    drs: number | null;
}

/**
 * Find index `i` such that `arr[i] <= target <= arr[i + 1]` (clamped to valid range).
 */
export function findBracketIndex(arr: number[], target: number): number {
    if (arr.length <= 1) return 0;
    if (target <= arr[0]) return 0;
    if (target >= arr[arr.length - 1]) return arr.length - 2;

    let lo = 0;
    let hi = arr.length - 2;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (arr[mid] <= target && target <= arr[mid + 1]) {
            return mid;
        }
        if (arr[mid] < target) {
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return Math.max(0, Math.min(arr.length - 2, lo));
}

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

function normalizeBrakeValue(val: number | boolean | undefined): number {
    if (typeof val === 'boolean') return val ? 100 : 0;
    if (typeof val === 'number' && !Number.isNaN(val)) {
        return Math.min(100, Math.max(0, val));
    }
    return 0;
}

function clampThrottle(val: number | undefined): number {
    if (typeof val !== 'number' || Number.isNaN(val)) return 0;
    return Math.min(100, Math.max(0, val));
}

/**
 * Resample all selected drivers onto a shared uniform distance grid (in meters)
 * so multi-driver Recharts traces align accurately against track distance and corner markers.
 */
export function buildAlignedChartData(
    telemetryData: Record<string, TelemetryData> | null,
    driverIds: string[],
    stepMeters = 10
): Array<Record<string, number | undefined>> {
    if (!telemetryData || driverIds.length === 0) return [];

    const activeDrivers = driverIds.filter((id) => {
        const d = telemetryData[id];
        return d && d.Distance && d.Distance.length > 0;
    });
    if (activeDrivers.length === 0) return [];

    const maxDistance = Math.max(
        ...activeDrivers.map((id) => telemetryData[id].Distance[telemetryData[id].Distance.length - 1])
    );
    if (!Number.isFinite(maxDistance) || maxDistance <= 0) return [];

    const step = Math.max(1, stepMeters);
    const grid: number[] = [];
    for (let d = 0; d <= maxDistance; d += step) {
        grid.push(Math.round(d * 10) / 10);
    }
    if (grid[grid.length - 1] < maxDistance) {
        grid.push(Math.round(maxDistance * 10) / 10);
    }

    return grid.map((dist) => {
        const point: Record<string, number | undefined> = { distance: dist };

        for (const drv of activeDrivers) {
            const data = telemetryData[drv];
            const dists = data.Distance;
            const firstDist = dists[0];
            const lastDist = dists[dists.length - 1];

            if (dist < firstDist - 1e-6 || dist > lastDist + 1e-6) {
                continue;
            }

            if (dists.length === 1) {
                point[`${drv}_Speed`] = data.Speed[0];
                point[`${drv}_Throttle`] = clampThrottle(data.Throttle[0]);
                point[`${drv}_Brake`] = normalizeBrakeValue(data.Brake?.[0]);
                point[`${drv}_nGear`] = data.nGear[0];
                point[`${drv}_RPM`] = data.RPM[0];
                continue;
            }

            const idx = findBracketIndex(dists, dist);
            const d0 = dists[idx];
            const d1 = dists[idx + 1];
            const span = d1 - d0;
            const t = span > 1e-9 ? Math.min(1, Math.max(0, (dist - d0) / span)) : 0;
            const nearestIdx = t < 0.5 ? idx : idx + 1;

            point[`${drv}_Speed`] = Math.round(lerp(data.Speed[idx], data.Speed[idx + 1], t) * 10) / 10;
            point[`${drv}_Throttle`] =
                Math.round(lerp(clampThrottle(data.Throttle[idx]), clampThrottle(data.Throttle[idx + 1]), t) * 10) / 10;
            point[`${drv}_Brake`] = normalizeBrakeValue(data.Brake?.[nearestIdx]);
            point[`${drv}_nGear`] = data.nGear[nearestIdx];
            point[`${drv}_RPM`] = Math.round(lerp(data.RPM[idx], data.RPM[idx + 1], t));
        }

        return point;
    });
}

/**
 * Rotate a 2D point by `rotationDeg` using FastF1's rotation convention:
 * [[cos, sin], [-sin, cos]].
 */
export function rotatePoint(x: number, y: number, rotationDeg: number): Point2D {
    const rad = (rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return {
        x: x * cos + y * sin,
        y: -x * sin + y * cos,
    };
}

/**
 * Build an SVG coordinate projection and closed track path from outline X/Y coordinates.
 * Flips Y so track orientation matches top-down circuit maps.
 */
export function createTrackProjection(
    outlineX: (number | null)[],
    outlineY: (number | null)[],
    rotationDeg = 0,
    width = 640,
    height = 420,
    padding = 36
): TrackProjection | null {
    const len = Math.min(outlineX.length, outlineY.length);
    if (len < 2) return null;

    const rotated: Point2D[] = [];
    for (let i = 0; i < len; i++) {
        const x = outlineX[i];
        const y = outlineY[i];
        if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) continue;
        const rp = rotatePoint(x, y, rotationDeg);
        // Flip Y for SVG downward axis
        rotated.push({ x: rp.x, y: -rp.y });
    }

    if (rotated.length < 2) return null;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of rotated) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
    }

    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const availW = Math.max(1, width - padding * 2);
    const availH = Math.max(1, height - padding * 2);
    const scale = Math.min(availW / spanX, availH / spanY);

    const offsetX = padding + (availW - spanX * scale) / 2;
    const offsetY = padding + (availH - spanY * scale) / 2;

    const transform = (rawX: number, rawY: number): Point2D => {
        const rp = rotatePoint(rawX, rawY, rotationDeg);
        return {
            x: offsetX + (rp.x - minX) * scale,
            y: offsetY + (-rp.y - minY) * scale,
        };
    };

    const svgPoints = rotated.map((p) => ({
        x: offsetX + (p.x - minX) * scale,
        y: offsetY + (p.y - minY) * scale,
    }));

    const commands = svgPoints
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
        .join(' ');

    return {
        viewBox: `0 0 ${width} ${height}`,
        width,
        height,
        outlinePath: `${commands} Z`,
        startPoint: svgPoints[0],
        transform,
    };
}

/**
 * Sample a driver's telemetry at `elapsedSeconds` using binary search + linear interpolation.
 */
export function sampleTelemetryAtTime(
    data: TelemetryData | undefined,
    elapsedSeconds: number
): InterpolatedSample | null {
    if (!data || !data.Time || data.Time.length === 0) return null;

    const times = data.Time;
    const firstTime = times[0];
    const lastTime = times[times.length - 1];
    const isOutsideFullSession =
        Boolean(data.IsFullRace) && (elapsedSeconds < firstTime - 0.5 || elapsedSeconds > lastTime + 2.0);
    const clampedTime = Math.min(Math.max(firstTime, elapsedSeconds), lastTime);

    if (times.length === 1) {
        const x0 = data.X?.[0];
        const y0 = data.Y?.[0];
        const validSingleXY = !isOutsideFullSession && x0 != null && y0 != null && Number.isFinite(x0) && Number.isFinite(y0);
        return {
            time: clampedTime,
            distance: data.Distance[0] ?? 0,
            speed: data.Speed[0] ?? 0,
            throttle: clampThrottle(data.Throttle[0]),
            brake: normalizeBrakeValue(data.Brake?.[0]),
            nGear: data.nGear[0] ?? 0,
            rpm: data.RPM[0] ?? 0,
            x: validSingleXY ? x0 : null,
            y: validSingleXY ? y0 : null,
            drs: data.DRS?.[0] ?? null,
        };
    }

    const idx = findBracketIndex(times, clampedTime);
    const t0 = times[idx];
    const t1 = times[idx + 1];
    const span = t1 - t0;
    const frac = span > 1e-9 ? Math.min(1, Math.max(0, (clampedTime - t0) / span)) : 0;
    const nearestIdx = frac < 0.5 ? idx : idx + 1;

    const x0 = data.X?.[idx];
    const x1 = data.X?.[idx + 1];
    const y0 = data.Y?.[idx];
    const y1 = data.Y?.[idx + 1];
    const hasXY =
        !isOutsideFullSession &&
        x0 != null &&
        x1 != null &&
        y0 != null &&
        y1 != null &&
        Number.isFinite(x0) &&
        Number.isFinite(x1) &&
        Number.isFinite(y0) &&
        Number.isFinite(y1);

    return {
        time: clampedTime,
        distance: lerp(data.Distance[idx] ?? 0, data.Distance[idx + 1] ?? 0, frac),
        speed: lerp(data.Speed[idx] ?? 0, data.Speed[idx + 1] ?? 0, frac),
        throttle: lerp(clampThrottle(data.Throttle[idx]), clampThrottle(data.Throttle[idx + 1]), frac),
        brake: normalizeBrakeValue(data.Brake?.[nearestIdx]),
        nGear: data.nGear[nearestIdx] ?? 0,
        rpm: Math.round(lerp(data.RPM[idx] ?? 0, data.RPM[idx + 1] ?? 0, frac)),
        x: hasXY ? lerp(x0, x1, frac) : null,
        y: hasXY ? lerp(y0, y1, frac) : null,
        drs: data.DRS ? (data.DRS[nearestIdx] ?? null) : null,
    };
}

/**
 * Convert a distance (in meters) along a driver's lap to the matching elapsed time (in seconds).
 */
export function distanceToTime(data: TelemetryData | undefined, targetDistance: number): number | null {
    if (!data || !data.Distance || !data.Time || data.Distance.length === 0) return null;
    const dists = data.Distance;
    const times = data.Time;
    if (dists.length === 1) return times[0] ?? 0;

    const clamped = Math.min(Math.max(dists[0], targetDistance), dists[dists.length - 1]);
    const idx = findBracketIndex(dists, clamped);
    const d0 = dists[idx];
    const d1 = dists[idx + 1];
    const span = d1 - d0;
    const frac = span > 1e-9 ? Math.min(1, Math.max(0, (clamped - d0) / span)) : 0;
    return lerp(times[idx], times[idx + 1], frac);
}

/**
 * Format elapsed/lap seconds as `h:mm:ss.mmm`, `m:ss.mmm`, or `ss.mmm`.
 */
export function formatLapTime(seconds: number | null | undefined): string {
    if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '--:--.---';
    const hours = Math.floor(seconds / 3600);
    const rem = seconds - hours * 3600;
    const mins = Math.floor(rem / 60);
    const secs = rem - mins * 60;
    const secStr = secs.toFixed(3).padStart(6, '0');
    if (hours > 0) {
        return `${hours}:${String(mins).padStart(2, '0')}:${secStr}`;
    }
    return mins > 0 ? `${mins}:${secStr}` : `${secStr}s`;
}

/**
 * Look up the active lap number and tyre compound at `elapsedSeconds` during replay.
 */
export function getActiveLapInfo(
    data: TelemetryData | undefined,
    elapsedSeconds: number
): { lap: number | null; compound: string | null } {
    if (!data) return { lap: null, compound: null };
    const transitions = data.LapTransitions;
    if (!transitions || transitions.length === 0) {
        return { lap: data.LapNumber ?? null, compound: data.Compound ?? null };
    }

    const times = transitions.map((t) => t.time);
    const idx = findBracketIndex(times, elapsedSeconds);
    const chosen =
        idx + 1 < transitions.length && elapsedSeconds >= transitions[idx + 1].time
            ? transitions[idx + 1]
            : transitions[idx];

    return {
        lap: chosen?.lap ?? data.LapNumber ?? null,
        compound: chosen?.compound ?? data.Compound ?? null,
    };
}

/**
 * Interpret FastF1/OpenF1 DRS status codes.
 * Returns `null` when DRS is unavailable (e.g., 2026 regulations).
 */
export function isDrsOpen(drsValue: number | null | undefined): boolean | null {
    if (drsValue == null || !Number.isFinite(drsValue)) return null;
    return drsValue >= 10;
}
