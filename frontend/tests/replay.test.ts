import assert from 'node:assert/strict';
import test from 'node:test';
import {
    buildAlignedChartData,
    createTrackProjection,
    distanceToTime,
    formatLapTime,
    getActiveLapInfo,
    isDrsOpen,
    rotatePoint,
    sampleTelemetryAtTime,
} from '../src/lib/replay.ts';
import type { TelemetryData } from '../src/services/api.ts';

const mockDriverA: TelemetryData = {
    Distance: [0, 50, 100],
    Speed: [100, 200, 150],
    Throttle: [80, 104, 0],
    Brake: [false, false, true],
    nGear: [3, 5, 4],
    RPM: [10000, 12000, 9000],
    Time: [0, 1, 2],
    X: [0, 100, 100],
    Y: [0, 0, 100],
    DRS: [0, 12, 8],
    LapTime: '0 days 00:00:02.000000',
};

const mockDriverB: TelemetryData = {
    Distance: [0, 30, 90],
    Speed: [110, 170, 230],
    Throttle: [90, 100, 100],
    Brake: [0, 0, 100],
    nGear: [3, 4, 6],
    RPM: [9500, 11000, 12500],
    Time: [0, 0.8, 1.9],
    X: [0, 60, 120],
    Y: [0, 0, 0],
    DRS: [null, null, null],
    LapTime: '0 days 00:00:01.900000',
};

test('buildAlignedChartData aligns two drivers onto shared distance grid and clamps throttle/brake', () => {
    const aligned = buildAlignedChartData({ '16': mockDriverA, '1': mockDriverB }, ['16', '1'], 50);
    assert.equal(aligned.length, 3);
    assert.equal(aligned[0].distance, 0);
    assert.equal(aligned[1].distance, 50);
    assert.equal(aligned[2].distance, 100);

    assert.equal(aligned[1]['16_Speed'], 200);
    assert.equal(aligned[1]['16_Throttle'], 100);
    assert.equal(aligned[1]['1_Speed'], 190);

    assert.equal(aligned[2]['16_Brake'], 100);
    assert.equal(aligned[2]['1_Speed'], undefined);
});

test('rotatePoint uses [[cos, sin], [-sin, cos]] rotation matrix', () => {
    const rotated = rotatePoint(100, 0, 90);
    assert.ok(Math.abs(rotated.x - 0) < 1e-6);
    assert.ok(Math.abs(rotated.y - -100) < 1e-6);
});

test('createTrackProjection generates closed SVG path preserving aspect ratio', () => {
    const proj = createTrackProjection([0, 100, 100, 0], [0, 0, 50, 50], 0, 400, 200, 20);
    assert.ok(proj);
    assert.equal(proj.viewBox, '0 0 400 200');
    assert.ok(proj.outlinePath.startsWith('M'));
    assert.ok(proj.outlinePath.endsWith('Z'));
});

test('sampleTelemetryAtTime linearly interpolates continuous channels and steps discrete ones', () => {
    const sample = sampleTelemetryAtTime(mockDriverA, 0.5);
    assert.ok(sample);
    assert.equal(sample.distance, 25);
    assert.equal(sample.speed, 150);
    assert.equal(sample.throttle, 90);
    assert.equal(sample.x, 50);
    assert.equal(sample.y, 0);
    assert.equal(sample.nGear, 5);
});

test('distanceToTime, formatLapTime, getActiveLapInfo, and isDrsOpen behave as expected', () => {
    assert.equal(distanceToTime(mockDriverA, 75), 1.5);
    assert.equal(formatLapTime(96.282), '1:36.282');
    assert.equal(formatLapTime(4986.801), '1:23:06.801');
    assert.equal(isDrsOpen(null), null);
    assert.equal(isDrsOpen(8), false);
    assert.equal(isDrsOpen(12), true);

    const fullRaceMock: TelemetryData = {
        ...mockDriverA,
        Time: [10, 11, 12],
        X: [100, null, 200],
        Y: [100, null, 200],
        IsFullRace: true,
        LapNumber: 1,
        TotalLaps: 3,
        LapTransitions: [
            { time: 10, lap: 1, compound: 'SOFT' },
            { time: 85.2, lap: 2, compound: 'SOFT' },
            { time: 171.0, lap: 3, compound: 'HARD' },
        ],
    };
    assert.deepEqual(getActiveLapInfo(fullRaceMock, 10), { lap: 1, compound: 'SOFT' });
    assert.deepEqual(getActiveLapInfo(fullRaceMock, 90), { lap: 2, compound: 'SOFT' });
    assert.deepEqual(getActiveLapInfo(fullRaceMock, 200), { lap: 3, compound: 'HARD' });
    assert.equal(sampleTelemetryAtTime(fullRaceMock, 2)?.x, null);
    assert.equal(sampleTelemetryAtTime(fullRaceMock, 11)?.x, null);
    assert.equal(sampleTelemetryAtTime(fullRaceMock, 20)?.x, null);
});
