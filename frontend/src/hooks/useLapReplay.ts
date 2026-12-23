import { useCallback, useEffect, useRef, useState } from 'react';

export type PlaybackSpeed = 0.5 | 1 | 2 | 4 | 8 | 16 | 32;

interface UseLapReplayOptions {
    duration: number;
}

export function useLapReplay({ duration }: UseLapReplayOptions) {
    const [playing, setPlaying] = useState(false);
    const [speed, setSpeed] = useState<PlaybackSpeed>(1);
    const [loop, setLoop] = useState(false);
    const [displayTime, setDisplayTime] = useState(0);

    const timeRef = useRef(0);
    const playingRef = useRef(false);
    const speedRef = useRef<PlaybackSpeed>(1);
    const loopRef = useRef(false);
    const durationRef = useRef(duration);
    const subscribersRef = useRef(new Set<(time: number) => void>());

    useEffect(() => {
        speedRef.current = speed;
    }, [speed]);

    useEffect(() => {
        loopRef.current = loop;
    }, [loop]);

    useEffect(() => {
        durationRef.current = duration;
    }, [duration]);

    const notifySubscribers = useCallback((t: number) => {
        subscribersRef.current.forEach((cb) => cb(t));
    }, []);

    const subscribe = useCallback((cb: (time: number) => void) => {
        subscribersRef.current.add(cb);
        return () => {
            subscribersRef.current.delete(cb);
        };
    }, []);

    const reset = useCallback(() => {
        playingRef.current = false;
        setPlaying(false);
        timeRef.current = 0;
        setDisplayTime(0);
        notifySubscribers(0);
    }, [notifySubscribers]);

    // requestAnimationFrame loop driving timeRef at 60fps and throttling React state to ~12 Hz
    useEffect(() => {
        if (!playing || duration <= 0) return;

        playingRef.current = true;
        let rafId = 0;
        let lastFrameMs = performance.now();
        let lastHudUpdateMs = lastFrameMs;

        const tick = (nowMs: number) => {
            if (!playingRef.current) return;

            const dtSec = Math.min(0.1, Math.max(0, (nowMs - lastFrameMs) / 1000));
            lastFrameMs = nowMs;

            let nextTime = timeRef.current + dtSec * speedRef.current;
            const maxDur = durationRef.current;

            if (nextTime >= maxDur) {
                if (loopRef.current && maxDur > 0) {
                    nextTime = nextTime % maxDur;
                } else {
                    nextTime = maxDur;
                    timeRef.current = nextTime;
                    notifySubscribers(nextTime);
                    setDisplayTime(nextTime);
                    playingRef.current = false;
                    setPlaying(false);
                    return;
                }
            }

            timeRef.current = nextTime;
            notifySubscribers(nextTime);

            if (nowMs - lastHudUpdateMs >= 80) {
                lastHudUpdateMs = nowMs;
                setDisplayTime(nextTime);
            }

            rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(rafId);
        };
    }, [playing, duration, notifySubscribers]);

    const play = useCallback(() => {
        if (durationRef.current <= 0) return;
        if (timeRef.current >= durationRef.current) {
            timeRef.current = 0;
            setDisplayTime(0);
            notifySubscribers(0);
        }
        playingRef.current = true;
        setPlaying(true);
    }, [notifySubscribers]);

    const pause = useCallback(() => {
        playingRef.current = false;
        setPlaying(false);
        setDisplayTime(timeRef.current);
    }, []);

    const togglePlay = useCallback(() => {
        if (playingRef.current) {
            pause();
        } else {
            play();
        }
    }, [pause, play]);

    const seek = useCallback(
        (seconds: number) => {
            const clamped = Math.min(Math.max(0, seconds), durationRef.current);
            timeRef.current = clamped;
            setDisplayTime(clamped);
            notifySubscribers(clamped);
        },
        [notifySubscribers]
    );

    const restart = useCallback(() => {
        seek(0);
        play();
    }, [seek, play]);

    return {
        playing,
        speed,
        loop,
        displayTime,
        timeRef,
        subscribe,
        play,
        pause,
        togglePlay,
        seek,
        restart,
        reset,
        setSpeed,
        setLoop,
    };
}
