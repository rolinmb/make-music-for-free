import {
  DEFAULT_HARMONICS,
  NUM_HARMONICS,
  NUM_OSCILLATORS,
  WAVEFORM_IDS,
} from "../final_config/constants.js";
import { wasmCall } from "../final_engine/wasm_bridge.js";

const oscillatorSettings = Array.from({ length: NUM_OSCILLATORS }, () => ({
  waveformType: "sine",
  harmonics: [...DEFAULT_HARMONICS],
}));

let waveformPanels = [];

export function getOscillatorWaveformId(index) {
  return WAVEFORM_IDS[oscillatorSettings[index]?.waveformType] ?? 0;
}

export function syncOscillatorsToWasm() {
  for (let i = 0; i < NUM_OSCILLATORS; i++) {
    const waveId = getOscillatorWaveformId(i);
    wasmCall("set_voice_waveform", i, waveId);

    oscillatorSettings[i].harmonics.forEach((amp, hIdx) => {
      wasmCall("set_harmonic", i, hIdx, Number(amp) || 0);
    });
  }
}

function getPanelOscillatorIndex(panel, fallback) {
  const raw = panel.dataset.oscillator;

  if (raw !== undefined && Number.isInteger(Number(raw))) {
    const value = Number(raw);

    const usesOneBasedIndexes = !waveformPanels.some(
      (item) => item.dataset.oscillator === "0",
    );

    const index =
      usesOneBasedIndexes && value >= 1 && value <= NUM_OSCILLATORS
        ? value - 1
        : value;

    if (index >= 0 && index < NUM_OSCILLATORS) {
      return index;
    }
  }

  return Math.min(fallback, NUM_OSCILLATORS - 1);
}

function getHarmonicInputs(panel) {
  const selectors = [
    ".harmonic-input",
    ".harmonic-control input",
    ".harmonic-controls input[type='range']",
    "input[data-harmonic]",
  ];

  for (const selector of selectors) {
    const found = Array.from(panel.querySelectorAll(selector));
    if (found.length) {
      return found.slice(0, NUM_HARMONICS);
    }
  }

  return [];
}

function createHarmonicControls(panel) {
  const container = panel.querySelector(".harmonic-controls");
  if (!container) return;

  if (getHarmonicInputs(panel).length > 0) return;

  const harmonicNames = [
    "Fundamental",
    "2nd Harmonic",
    "3rd Harmonic",
    "4th Harmonic",
    "5th Harmonic",
    "6th Harmonic",
    "7th Harmonic",
    "8th Harmonic",
  ];

  harmonicNames.forEach((name, index) => {
    const label = document.createElement("label");
    label.className = "harmonic-control";

    const text = document.createElement("span");
    text.textContent = name;

    const input = document.createElement("input");
    input.type = "range";
    input.className = "harmonic-input";
    input.min = "-1";
    input.max = "1";
    input.step = "0.01";
    input.value = String(DEFAULT_HARMONICS[index]);
    input.dataset.harmonic = String(index);

    label.append(text, input);
    container.appendChild(label);
  });
}

function updateWaveformPanel(
  panel,
  index,
  display = null,
  customSection = null,
) {
  display ||= panel.querySelector(".waveform-value, [data-waveform-value]");
  customSection ||= panel.querySelector(".custom-waveform-section");

  const type = oscillatorSettings[index].waveformType;

  if (display) {
    display.textContent = type.charAt(0).toUpperCase() + type.slice(1);
  }

  if (customSection) {
    customSection.hidden = type !== "custom";
  }
}

export function initWaveformControls() {
  waveformPanels = Array.from(
    document.querySelectorAll(".oscillator-waveform"),
  );

  waveformPanels.forEach((panel, panelPosition) => {
    const index = getPanelOscillatorIndex(panel, panelPosition);

    const select = panel.querySelector(".waveform-type, select[data-waveform]");
    const display = panel.querySelector(
      ".waveform-value, [data-waveform-value]",
    );
    const customSection = panel.querySelector(".custom-waveform-section");

    createHarmonicControls(panel);

    const harmonicInputs = getHarmonicInputs(panel);
    const resetButton = panel.querySelector(
      ".reset-waveform, [data-reset-harmonics]",
    );

    if (select) {
      select.value = oscillatorSettings[index].waveformType;

      select.addEventListener("change", () => {
        const allowed = ["sine", "square", "sawtooth", "triangle", "custom"];
        const type = allowed.includes(select.value) ? select.value : "sine";
        oscillatorSettings[index].waveformType = type;

        updateWaveformPanel(panel, index);
        wasmCall("set_voice_waveform", index, WAVEFORM_IDS[type] ?? 0);
      });
    }

    harmonicInputs.forEach((input, harmonicIndex) => {
      input.dataset.harmonicIndex = String(harmonicIndex);
      input.value = String(
        oscillatorSettings[index].harmonics[harmonicIndex] ?? 0,
      );

      input.addEventListener("input", () => {
        const amp = Number(input.value);
        oscillatorSettings[index].harmonics[harmonicIndex] = amp;
        wasmCall("set_harmonic", index, harmonicIndex, amp);
      });
    });

    if (resetButton) {
      resetButton.addEventListener("click", () => {
        oscillatorSettings[index].harmonics = [...DEFAULT_HARMONICS];

        harmonicInputs.forEach((input, harmonicIndex) => {
          const amp = DEFAULT_HARMONICS[harmonicIndex];
          input.value = String(amp);
          wasmCall("set_harmonic", index, harmonicIndex, amp);
        });
      });
    }

    updateWaveformPanel(panel, index, display, customSection);
  });
}
