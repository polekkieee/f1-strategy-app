import { create } from "zustand";

export interface AnalysisStore {
  isAnalysisOpen: boolean;
  openAnalysis: () => void;
  closeAnalysis: () => void;
}

export const useAnalysisStore = create<AnalysisStore>((set) => ({
  isAnalysisOpen: false,
  openAnalysis: () => set({ isAnalysisOpen: true }),
  closeAnalysis: () => set({ isAnalysisOpen: false }),
}));
