export const WASM_URL = "prod_wasm/driver_v0.wasm";
export const MAX_FX_SLOTS = 8;
export const NUM_OSCILLATORS = 3;
export const NUM_HARMONICS = 8;
export const DEFAULT_HARMONICS = [1, 0, 0, 0, 0, 0, 0, 0];

export const NOTES = {
  q: { name: "C4", frequency: 261.63 },
  w: { name: "D4", frequency: 293.66 },
  e: { name: "E4", frequency: 329.63 },
  r: { name: "F4", frequency: 349.23 },
  t: { name: "G4", frequency: 392.0 },
  y: { name: "A4", frequency: 440.0 },
  u: { name: "B4", frequency: 493.88 },
  i: { name: "C5", frequency: 523.25 },
  o: { name: "D5", frequency: 587.33 },
};

export const NOTE_IDS = Object.fromEntries(
  Object.keys(NOTES).map((key, index) => [key, index + 1]),
);

export const WAVEFORM_IDS = {
  sine: 0,
  square: 1,
  sawtooth: 2,
  triangle: 3,
  custom: 4,
};

export const EFFECT_TYPE_IDS = {
  filter: 1,
  delay: 2,
  distortion: 3,
  reverb: 4,
};

export const EFFECT_DEFINITIONS = {
  filter: {
    name: "Filter",
    parameters: [
      {
        key: "frequency",
        label: "Cutoff",
        min: 40,
        max: 18000,
        step: 1,
        value: 5000,
        unit: " Hz",
      },
      {
        key: "Q",
        label: "Resonance",
        min: 0.1,
        max: 20,
        step: 0.1,
        value: 0.7,
      },
    ],
  },

  delay: {
    name: "Delay",
    parameters: [
      {
        key: "delayTime",
        label: "Time",
        min: 0.01,
        max: 1.5,
        step: 0.01,
        value: 0.25,
        unit: " s",
      },
      {
        key: "feedback",
        label: "Feedback",
        min: 0,
        max: 0.85,
        step: 0.01,
        value: 0.3,
      },
      {
        key: "mix",
        label: "Wet mix",
        min: 0,
        max: 1,
        step: 0.01,
        value: 0.35,
      },
    ],
  },

  distortion: {
    name: "Distortion",
    parameters: [
      {
        key: "amount",
        label: "Drive",
        min: 0,
        max: 1000,
        step: 1,
        value: 180,
      },
      {
        key: "mix",
        label: "Wet mix",
        min: 0,
        max: 1,
        step: 0.01,
        value: 0.7,
      },
    ],
  },

  reverb: {
    name: "Reverb",
    parameters: [
      {
        key: "decay",
        label: "Decay",
        min: 0.2,
        max: 6,
        step: 0.1,
        value: 2,
        unit: " s",
      },
      {
        key: "mix",
        label: "Wet mix",
        min: 0,
        max: 1,
        step: 0.01,
        value: 0.25,
      },
    ],
  },
};
