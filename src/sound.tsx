import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  loadSoundPrefs,
  playSoundEffect,
  saveSoundPrefs,
  type SoundEffect,
  type SoundPreferences,
} from './lib/sound';

interface SoundContextValue {
  muted: boolean;
  volume: number;
  toggleMuted: () => void;
  setMuted: (muted: boolean) => void;
  setVolume: (volume: number) => void;
  play: (effect: SoundEffect) => void;
}

const SoundContext = createContext<SoundContextValue | null>(null);

export function SoundProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<SoundPreferences>(() => loadSoundPrefs());

  const updatePrefs = useCallback((next: SoundPreferences) => {
    const normalized: SoundPreferences = {
      muted: Boolean(next.muted),
      volume: Math.max(0, Math.min(1, Math.round(next.volume * 100) / 100)),
    };
    setPrefs(normalized);
    saveSoundPrefs(normalized);
  }, []);

  const toggleMuted = useCallback(() => {
    setPrefs((prev) => {
      const next: SoundPreferences = { ...prev, muted: !prev.muted };
      saveSoundPrefs(next);
      return next;
    });
  }, []);

  const setMuted = useCallback(
    (muted: boolean) => {
      updatePrefs({ ...prefs, muted });
    },
    [prefs, updatePrefs],
  );

  const setVolume = useCallback(
    (volume: number) => {
      setPrefs((prev) => {
        const clamped = Math.max(0, Math.min(1, Math.round(volume * 100) / 100));
        const next: SoundPreferences = {
          muted: clamped === 0 ? true : prev.muted && volume > 0 ? false : prev.muted,
          volume: clamped,
        };
        saveSoundPrefs(next);
        return next;
      });
    },
    [],
  );

  const play = useCallback(
    (effect: SoundEffect) => {
      playSoundEffect(effect, prefs);
    },
    [prefs],
  );

  const value = useMemo<SoundContextValue>(
    () => ({
      muted: prefs.muted,
      volume: prefs.volume,
      toggleMuted,
      setMuted,
      setVolume,
      play,
    }),
    [prefs.muted, prefs.volume, toggleMuted, setMuted, setVolume, play],
  );

  return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>;
}

export function useSound(): SoundContextValue {
  const ctx = useContext(SoundContext);
  if (!ctx) {
    throw new Error('useSound must be used inside SoundProvider');
  }
  return ctx;
}
