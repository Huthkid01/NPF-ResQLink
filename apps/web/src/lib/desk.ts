import { create } from "zustand";

type DeskState = {
  sound: boolean;
  freshIds: string[];
  setSound: (sound: boolean) => void;
  markFresh: (id: string) => void;
};

function storedSound(): boolean {
  try {
    return localStorage.getItem("resqlink.deskSound") === "on";
  } catch {
    return false;
  }
}

export const useDeskStore = create<DeskState>((set) => ({
  sound: storedSound(),
  freshIds: [],
  setSound: (sound) => {
    try {
      localStorage.setItem("resqlink.deskSound", sound ? "on" : "off");
    } catch {
      // The desk still works if the browser refuses storage.
    }
    set({ sound });
  },
  markFresh: (id) =>
    set((state) => ({
      freshIds: state.freshIds.includes(id) ? state.freshIds : [id, ...state.freshIds].slice(0, 40),
    })),
}));

export function playDeskTone() {
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return;
  const context = new Context();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.value = 880;
  gain.gain.setValueAtTime(0.05, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.18);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + 0.18);
  oscillator.onended = () => void context.close();
}
