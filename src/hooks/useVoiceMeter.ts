import { useEffect, useRef, useState } from 'react';

export type MicStatus = 'idle' | 'active' | 'denied' | 'unsupported';

export interface UseVoiceMeterResult {
  volume: number;
  isSpeaking: boolean;
  micStatus: MicStatus;
}

const DEFAULT_THRESHOLD = 0.12;
const POLL_INTERVAL_MS = 60;

export function useVoiceMeter(
  enabled: boolean,
  threshold: number = DEFAULT_THRESHOLD
): UseVoiceMeterResult {
  const [volume, setVolume] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micStatus, setMicStatus] = useState<MicStatus>('idle');

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const bufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const intervalRef = useRef<number | null>(null);
  const thresholdRef = useRef(threshold);
  thresholdRef.current = threshold;

  useEffect(() => {
    if (!enabled) {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      try {
        sourceRef.current?.disconnect();
      } catch {
        // abaikan
      }
      try {
        analyserRef.current?.disconnect();
      } catch {
        // abaikan
      }
      if (audioCtxRef.current) {
        try {
          void audioCtxRef.current.close();
        } catch {
          // abaikan
        }
        audioCtxRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      analyserRef.current = null;
      sourceRef.current = null;
      bufferRef.current = null;
      setVolume(0);
      setIsSpeaking(false);
      setMicStatus('idle');
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setMicStatus('unsupported');
      setIsSpeaking(false);
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      setMicStatus('unsupported');
      setIsSpeaking(false);
      return;
    }

    let cancelled = false;

    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          try {
            await ctx.resume();
          } catch {
            // abaikan
          }
        }

        const source = ctx.createMediaStreamSource(stream);
        sourceRef.current = source;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.6;
        analyserRef.current = analyser;
        source.connect(analyser);

        const buf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        bufferRef.current = buf;

        setMicStatus('active');

        intervalRef.current = window.setInterval(() => {
          const a = analyserRef.current;
          const b = bufferRef.current;
          if (!a || !b) return;
          a.getByteTimeDomainData(b);
          let sum = 0;
          for (let i = 0; i < b.length; i++) {
            const v = (b[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / b.length);
          const vol = Math.max(0, Math.min(1, rms));
          setVolume(vol);
          setIsSpeaking(vol >= thresholdRef.current);
        }, POLL_INTERVAL_MS);
      } catch (err) {
        if (cancelled) return;
        const e = err as { name?: string };
        if (
          e.name === 'NotAllowedError' ||
          e.name === 'PermissionDeniedError' ||
          e.name === 'SecurityError'
        ) {
          setMicStatus('denied');
        } else if (e.name === 'NotFoundError') {
          setMicStatus('unsupported');
        } else {
          setMicStatus('denied');
        }
        setIsSpeaking(false);
        setVolume(0);
      }
    };

    void start();

    return () => {
      cancelled = true;
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      try {
        sourceRef.current?.disconnect();
      } catch {
        // abaikan
      }
      try {
        analyserRef.current?.disconnect();
      } catch {
        // abaikan
      }
      if (audioCtxRef.current) {
        try {
          void audioCtxRef.current.close();
        } catch {
          // abaikan
        }
        audioCtxRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      analyserRef.current = null;
      sourceRef.current = null;
      bufferRef.current = null;
    };
  }, [enabled]);

  return { volume, isSpeaking, micStatus };
}
