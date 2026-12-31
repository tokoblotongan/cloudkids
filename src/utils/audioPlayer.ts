import type { LessonItem } from '../types/game';

interface ActiveAudio {
  audio: HTMLAudioElement;
  cleanup: () => void;
}

let active: ActiveAudio | null = null;

function stopActive(): void {
  if (!active) return;
  try {
    active.cleanup();
  } catch {
    // abaikan
  }
  active = null;
}

function speakFallback(text: string): void {
  if (typeof window === 'undefined') return;
  const synth = window.speechSynthesis;
  if (!synth) return;
  try {
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'id-ID';
    utter.rate = 0.85;
    utter.pitch = 1.1;
    synth.speak(utter);
  } catch {
    // abaikan
  }
}

export function playLessonAudio(item: LessonItem): void {
  if (typeof window === 'undefined') return;
  stopActive();

  const src = `/audio/${item.id}.mp3`;
  const audio = new Audio();
  audio.preload = 'auto';
  audio.src = src;

  let fellBack = false;

  const fallback = () => {
    if (fellBack) return;
    fellBack = true;
    stopActive();
    speakFallback(item.speechText);
  };

  const cleanup = () => {
    try {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    } catch {
      // abaikan
    }
  };

  active = { audio, cleanup };

  audio.addEventListener('error', fallback, { once: true });

  const onEnded = () => {
    stopActive();
  };
  audio.addEventListener('ended', onEnded, { once: true });

  const playPromise = audio.play();
  if (playPromise && typeof playPromise.catch === 'function') {
    playPromise.catch(() => {
      fallback();
    });
  }
}
