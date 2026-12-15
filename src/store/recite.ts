import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/** `live` follows the reader on the device; `groq` checks after they stop. */
export type ReciteEngine = 'live' | 'groq';

interface ReciteState {
  engine: ReciteEngine;
  /** Hide each word until it has been recited. */
  hideText: boolean;
  /** The live model was downloaded before, so it loads from the browser cache. */
  modelReady: boolean;
  /** Mushaf page recited last; where reading resumes without a plan. */
  lastPage: number;
  /** Evaluations already saved, so opening a link again does not count twice. */
  savedEvaluations: string[];

  setEngine: (engine: ReciteEngine) => void;
  setHideText: (hideText: boolean) => void;
  setModelReady: (modelReady: boolean) => void;
  setLastPage: (lastPage: number) => void;
  addSavedEvaluation: (seed: string) => void;
}

export const useReciteStore = create<ReciteState>()(
  persist(
    (set) => ({
      engine: 'live',
      hideText: false,
      modelReady: false,
      lastPage: 1,
      savedEvaluations: [],

      setEngine: (engine) => set({ engine }),
      setHideText: (hideText) => set({ hideText }),
      setModelReady: (modelReady) => set({ modelReady }),
      setLastPage: (lastPage) => set({ lastPage }),
      addSavedEvaluation: (seed) =>
        set((state) => ({ savedEvaluations: [...state.savedEvaluations, seed].slice(-100) })),
    }),
    { name: 'muhafiz-recite', storage: createJSONStorage(() => AsyncStorage) }
  )
);
