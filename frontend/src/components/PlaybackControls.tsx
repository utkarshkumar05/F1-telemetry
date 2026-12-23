import { useEffect } from 'react';
import type { PlaybackSpeed } from '../hooks/useLapReplay';
import { formatLapTime } from '../lib/replay';

interface PlaybackControlsProps {
    playing: boolean;
    speed: PlaybackSpeed;
    loop: boolean;
    displayTime: number;
    duration: number;
    onTogglePlay: () => void;
    onRestart: () => void;
    onSeek: (time: number) => void;
    onSpeedChange: (speed: PlaybackSpeed) => void;
    onLoopChange: (loop: boolean) => void;
}

const SINGLE_LAP_SPEEDS: PlaybackSpeed[] = [0.5, 1, 2, 4];
const FULL_RACE_SPEEDS: PlaybackSpeed[] = [1, 2, 4, 8, 16, 32];

const PlaybackControls = ({
    playing,
    speed,
    loop,
    displayTime,
    duration,
    onTogglePlay,
    onRestart,
    onSeek,
    onSpeedChange,
    onLoopChange,
}: PlaybackControlsProps) => {
    const isLongSession = duration > 300;
    const speeds = isLongSession ? FULL_RACE_SPEEDS : SINGLE_LAP_SPEEDS;
    const seekStep = isLongSession ? 30 : 5;

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') {
                return;
            }
            if (e.code === 'Space') {
                e.preventDefault();
                onTogglePlay();
            } else if (e.code === 'ArrowLeft') {
                e.preventDefault();
                onSeek(displayTime - seekStep);
            } else if (e.code === 'ArrowRight') {
                e.preventDefault();
                onSeek(displayTime + seekStep);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [displayTime, onSeek, onTogglePlay, seekStep]);

    return (
        <div className="bg-surface-container border border-outline-variant rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={onTogglePlay}
                        className="bg-primary text-on-primary px-4 py-2 rounded-md text-sm font-semibold hover:bg-primary-container hover:text-on-primary-container transition-colors"
                    >
                        {playing ? 'Pause' : 'Play'}
                    </button>
                    <button
                        type="button"
                        onClick={onRestart}
                        className="bg-surface-container-highest text-on-surface px-3 py-2 rounded-md text-sm font-medium hover:bg-surface-bright transition-colors"
                    >
                        Restart
                    </button>
                    <button
                        type="button"
                        onClick={() => onLoopChange(!loop)}
                        className={`px-3 py-2 rounded-md text-sm font-medium border transition-colors ${
                            loop
                                ? 'bg-primary-container text-on-primary-container border-primary'
                                : 'bg-surface-container-lowest text-on-surface-variant border-outline-variant hover:text-on-surface'
                        }`}
                    >
                        Loop {loop ? 'On' : 'Off'}
                    </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-on-surface-variant uppercase tracking-wider mr-1">Speed</span>
                    {speeds.map((s) => (
                        <button
                            key={s}
                            type="button"
                            onClick={() => onSpeedChange(s)}
                            className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors ${
                                speed === s
                                    ? 'bg-primary text-on-primary'
                                    : 'bg-surface-container-highest text-on-surface-variant hover:text-on-surface'
                            }`}
                        >
                            {s}x
                        </button>
                    ))}
                </div>
            </div>

            <div className="flex items-center gap-3">
                <span className="font-mono text-xs text-on-surface w-24">{formatLapTime(displayTime)}</span>
                <input
                    type="range"
                    min={0}
                    max={duration > 0 ? duration : 1}
                    step={isLongSession ? 0.5 : 0.05}
                    value={Math.min(displayTime, duration)}
                    onChange={(e) => onSeek(Number(e.target.value))}
                    aria-label="Lap replay timeline"
                    className="flex-1 accent-primary cursor-pointer"
                />
                <span className="font-mono text-xs text-on-surface-variant w-24 text-right">
                    {formatLapTime(duration)}
                </span>
            </div>

            <p className="text-[11px] text-on-surface-variant">
                Shortcuts: Space to play/pause, Left/Right arrows to seek ±{seekStep}s.
            </p>
        </div>
    );
};

export default PlaybackControls;
