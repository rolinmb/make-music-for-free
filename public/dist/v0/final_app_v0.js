"use strict";

// -----------------------------------------------------------------------------
// KEYBOARD / INSTRUMENT CONFIGURATION
// -----------------------------------------------------------------------------

const notes = {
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

const NOTE_IDS = Object.fromEntries(
  Object.keys(notes).map((key, index) => [key, index + 1]),
);

const WAVEFORM_IDS = {
  sine: 0,
  square: 1,
  sawtooth: 2,
  triangle: 3,
  custom: 4,
};

const EFFECT_TYPE_IDS = {
  filter: 1,
  delay: 2,
  distortion: 3,
  reverb: 4,
};

const WASM_URL = "dev_wasm/dev_driver_v0.wasm"; //dev_driver_v1;
const MAX_FX_SLOTS = 8;

const NUM_OSCILLATORS = 3;
const NUM_HARMONICS = 8;

const DEFAULT_HARMONICS = [1, 0, 0, 0, 0, 0, 0, 0];

const oscillatorSettings = Array.from({ length: NUM_OSCILLATORS }, () => ({
  waveformType: "sine",
  harmonics: [...DEFAULT_HARMONICS],
}));

// Each index maps to oscillator channel 0 / 1 / 2 in driver.wasm.
const fxChains = Array.from({ length: NUM_OSCILLATORS }, () => []);

const activeNotes = new Set();
const activeKeys = new Set();

// -----------------------------------------------------------------------------
// AUDIO GRAPH & WASM ENGINE STATE
// -----------------------------------------------------------------------------

let masterAudioContext = null;
let masterGain = null;
let metronomeGain = null;
let recordingDestination = null;

let wasmBytesPromise = null;
let wasmAudioNode = null;
let wasmWorkletPort = null;
let wasmDirectInstance = null;
let wasmDirectOutPtr = 0;
let wasmReady = false;
let wasmInitPromise = null;
const pendingWasmCalls = [];

// -----------------------------------------------------------------------------
// DOM REFERENCES
// -----------------------------------------------------------------------------

let playingNotes;
let pianoKeys;

let masterVolumeSlider;
let masterVolumeValue;

let oscillatorVolumeSliders = [];
let oscillatorVolumeValues = [];

let waveformPanels = [];

let fxSection;
let fxTabs = [];
let fxRacks = [];

let fxSettingsOverlay;
let fxSettingsTitle;
let fxSettingsContent;
let closeFxSettingsButton;

let fxAddSelect;
let fxAddButton;

let activeFxOscillator = 0;
let activeFxSettings = null;

let bpmInput;
let metronomeVolumeSlider;
let metronomeVolumeValue;
let startMetronomeButton;
let stopMetronomeButton;
let metronomeStatus;

let metronomeInterval = null;
let isStartingMetronome = false;

let recordingFormatSelect;
let startRecordingButton;
let stopRecordingButton;
let recordingDownload;
let recordingStatus;

let availableRecordingFormats = [];
let activeRecordingFormat = null;

let mediaRecorder = null;
let recordedChunks = [];
let recordingUrl = null;

let isStartingRecording = false;

// -----------------------------------------------------------------------------
// APP INITIALIZATION
// -----------------------------------------------------------------------------

async function initApp() {
  playingNotes = document.getElementById("playing-notes");
  pianoKeys = document.querySelectorAll(".piano-key");

  masterVolumeSlider = document.getElementById("master-volume");
  masterVolumeValue = document.getElementById("master-volume-value");

  oscillatorVolumeSliders = [
    document.getElementById("oscillator1-volume"),
    document.getElementById("oscillator2-volume"),
    document.getElementById("oscillator3-volume"),
  ];

  oscillatorVolumeValues = [
    document.getElementById("oscillator1-volume-value"),
    document.getElementById("oscillator2-volume-value"),
    document.getElementById("oscillator3-volume-value"),
  ];

  waveformPanels = Array.from(
    document.querySelectorAll(".oscillator-waveform"),
  );

  fxSection = document.getElementById("fx-section");

  bpmInput = document.getElementById("bpm-input");
  metronomeVolumeSlider = document.getElementById("metronome-volume");
  metronomeVolumeValue = document.getElementById("metronome-volume-value");

  startMetronomeButton = document.getElementById("metronome-start-button");
  stopMetronomeButton = document.getElementById("metronome-stop-button");
  metronomeStatus = document.getElementById("metronome-status");

  recordingFormatSelect = document.getElementById("recording-formats");
  startRecordingButton = document.getElementById("start-recording-button");
  stopRecordingButton = document.getElementById("stop-recording-button");
  recordingDownload = document.getElementById("recording-download");
  recordingStatus = document.getElementById("recording-status");

  // Begin fetching driver.wasm early so it is ready on first note/interaction.
  preloadWasmBytes().catch((error) => {
    console.error("Failed to preload driver.wasm:", error);
  });

  initVolumeControls();
  initWaveformControls();
  initFxUI();

  initMetronome();

  initRecordingFormats();
  initRecording();

  initKeyboardControls();
  initPointerControls();

  initWindowEvents();

  updateKeyboard();
  updatePlayingNotes();

  console.log("Application initialized.");
}

function getSliderGain(slider, fallback) {
  if (!slider) return fallback;

  const value = Number(slider.value);

  return Number.isFinite(value) ? Math.max(0, value) / 100 : fallback;
}

// -----------------------------------------------------------------------------
// WASM DRIVER BRIDGE (AUDIOWORKLET + SCRIPTPROCESSOR FALLBACK)
// -----------------------------------------------------------------------------

function preloadWasmBytes() {
  if (!wasmBytesPromise) {
    wasmBytesPromise = fetch(WASM_URL).then((response) => {
      if (!response.ok) {
        throw new Error(`Unable to load ${WASM_URL} (${response.status})`);
      }
      return response.arrayBuffer();
    });
  }
  return wasmBytesPromise;
}

function wasmCall(fn, ...args) {
  if (!wasmReady) {
    pendingWasmCalls.push({ fn, args });
    return;
  }

  if (wasmWorkletPort) {
    wasmWorkletPort.postMessage({ type: "call", fn, args });
  } else if (
    wasmDirectInstance &&
    typeof wasmDirectInstance.exports[fn] === "function"
  ) {
    wasmDirectInstance.exports[fn](...args);
  }
}

function flushPendingWasmCalls() {
  while (pendingWasmCalls.length > 0) {
    const { fn, args } = pendingWasmCalls.shift();
    wasmCall(fn, ...args);
  }
}

function syncAllWasmState() {
  for (let i = 0; i < NUM_OSCILLATORS; i++) {
    const defaultVol = i === 0 ? 0.8 : 0;
    const vol = getSliderGain(oscillatorVolumeSliders[i], defaultVol);
    wasmCall("set_channel_volume", i, vol);

    const waveId = WAVEFORM_IDS[oscillatorSettings[i].waveformType] ?? 0;
    wasmCall("set_voice_waveform", i, waveId);

    oscillatorSettings[i].harmonics.forEach((amp, hIdx) => {
      wasmCall("set_harmonic", i, hIdx, Number(amp) || 0);
    });

    syncFxChainToWasm(i);
  }
}

function buildWorkletProcessorSource() {
  return `
class WasmSynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.exports = null;
    this.outPtr = 0;
    this.capacity = 0;
    this.port.onmessage = async (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === "init") {
        try {
          const { instance } = await WebAssembly.instantiate(msg.wasmBytes);
          this.exports = instance.exports;
          this.exports.audio_init(msg.sampleRate);
          this.outPtr = this.exports.get_output_buffer();
          this.capacity = this.exports.get_output_capacity();
          this.port.postMessage({ type: "ready" });
        } catch (err) {
          this.port.postMessage({ type: "error", message: String(err) });
        }
      } else if (msg.type === "call" && this.exports) {
        const fn = this.exports[msg.fn];
        if (typeof fn === "function") {
          fn(...msg.args);
        }
      }
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const left = output[0];
    const right = output[1] || output[0];
    const frames = left.length;

    if (!this.exports) {
      left.fill(0);
      if (right !== left) right.fill(0);
      return true;
    }

    let offset = 0;
    while (offset < frames) {
      const chunk = Math.min(frames - offset, this.capacity || 2048);
      const written = this.exports.process_audio(chunk, this.outPtr);
      const buf = new Float32Array(
        this.exports.memory.buffer,
        this.outPtr,
        written * 2,
      );
      for (let i = 0; i < written; i++) {
        left[offset + i] = buf[i * 2];
        if (right !== left) {
          right[offset + i] = buf[i * 2 + 1];
        }
      }
      offset += written || chunk;
    }
    return true;
  }
}
registerProcessor("wasm-synth-processor", WasmSynthProcessor);
`;
}

async function initWasmEngine() {
  if (wasmInitPromise) return wasmInitPromise;

  wasmInitPromise = (async () => {
    const wasmBytes = await preloadWasmBytes();

    if (
      masterAudioContext.audioWorklet &&
      typeof AudioWorkletNode !== "undefined"
    ) {
      try {
        const blob = new Blob([buildWorkletProcessorSource()], {
          type: "application/javascript",
        });
        const workletUrl = URL.createObjectURL(blob);

        try {
          await masterAudioContext.audioWorklet.addModule(workletUrl);
        } finally {
          URL.revokeObjectURL(workletUrl);
        }

        const node = new AudioWorkletNode(
          masterAudioContext,
          "wasm-synth-processor",
          {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          },
        );

        await new Promise((resolve, reject) => {
          node.port.onmessage = (event) => {
            if (event.data?.type === "ready") {
              resolve();
            } else if (event.data?.type === "error") {
              reject(new Error(event.data.message));
            }
          };
          // Clone buffer so fallback can still use wasmBytes if needed.
          const copy = wasmBytes.slice(0);
          node.port.postMessage(
            {
              type: "init",
              wasmBytes: copy,
              sampleRate: masterAudioContext.sampleRate,
            },
            [copy],
          );
        });

        wasmAudioNode = node;
        wasmWorkletPort = node.port;
        wasmAudioNode.connect(masterGain);
        wasmReady = true;
        syncAllWasmState();
        flushPendingWasmCalls();
        return;
      } catch (workletError) {
        console.warn(
          "AudioWorklet unavailable, falling back to ScriptProcessorNode:",
          workletError,
        );
      }
    }

    // Fallback: ScriptProcessorNode on main thread
    const { instance } = await WebAssembly.instantiate(wasmBytes.slice(0));
    wasmDirectInstance = instance;
    wasmDirectInstance.exports.audio_init(masterAudioContext.sampleRate);
    wasmDirectOutPtr = wasmDirectInstance.exports.get_output_buffer();

    const bufferSize = 1024;
    const scriptNode = masterAudioContext.createScriptProcessor(
      bufferSize,
      0,
      2,
    );

    scriptNode.onaudioprocess = (event) => {
      const left = event.outputBuffer.getChannelData(0);
      const right = event.outputBuffer.getChannelData(1);
      const exports = wasmDirectInstance.exports;
      const frames = left.length;
      const capacity = exports.get_output_capacity();

      let offset = 0;
      while (offset < frames) {
        const chunk = Math.min(frames - offset, capacity);
        const written = exports.process_audio(chunk, wasmDirectOutPtr);
        const buf = new Float32Array(
          exports.memory.buffer,
          wasmDirectOutPtr,
          written * 2,
        );
        for (let i = 0; i < written; i++) {
          left[offset + i] = buf[i * 2];
          right[offset + i] = buf[i * 2 + 1];
        }
        offset += written || chunk;
      }
    };

    wasmAudioNode = scriptNode;
    wasmAudioNode.connect(masterGain);
    wasmReady = true;
    syncAllWasmState();
    flushPendingWasmCalls();
  })();

  return wasmInitPromise;
}

// -----------------------------------------------------------------------------
// SHARED AUDIO CONTEXT AND SIGNAL ROUTING
// -----------------------------------------------------------------------------

function initAudio() {
  if (!masterAudioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) {
      throw new Error("This browser does not support the Web Audio API.");
    }

    masterAudioContext = new AudioContextClass();

    masterGain = masterAudioContext.createGain();
    masterGain.gain.value = getSliderGain(masterVolumeSlider, 0.5);
    masterGain.connect(masterAudioContext.destination);

    // Recording receives the master mix.
    recordingDestination = masterAudioContext.createMediaStreamDestination();
    masterGain.connect(recordingDestination);

    // Metronome is connected directly to speakers, not recording.
    metronomeGain = masterAudioContext.createGain();
    metronomeGain.gain.value = getSliderGain(metronomeVolumeSlider, 0.8);
    metronomeGain.connect(masterAudioContext.destination);
  }

  return initWasmEngine();
}

// -----------------------------------------------------------------------------
// MASTER / OSCILLATOR VOLUME CONTROLS
// -----------------------------------------------------------------------------

function initVolumeControls() {
  if (masterVolumeSlider) {
    if (masterVolumeValue) {
      masterVolumeValue.textContent = `${masterVolumeSlider.value}%`;
    }

    masterVolumeSlider.addEventListener("input", () => {
      const value = Number(masterVolumeSlider.value) / 100;

      if (masterGain && masterAudioContext) {
        masterGain.gain.setTargetAtTime(
          value,
          masterAudioContext.currentTime,
          0.015,
        );
      }

      if (masterVolumeValue) {
        masterVolumeValue.textContent = `${masterVolumeSlider.value}%`;
      }
    });
  }

  oscillatorVolumeSliders.forEach((slider, index) => {
    if (!slider) return;

    const display = oscillatorVolumeValues[index];

    if (display) {
      display.textContent = `${slider.value}%`;
    }

    slider.addEventListener("input", () => {
      const value = Number(slider.value) / 100;

      setOscillatorVolume(index, value);

      if (display) {
        display.textContent = `${slider.value}%`;
      }
    });
  });

  if (metronomeVolumeSlider) {
    if (metronomeVolumeValue) {
      metronomeVolumeValue.textContent = `${metronomeVolumeSlider.value}%`;
    }

    metronomeVolumeSlider.addEventListener("input", () => {
      const value = Number(metronomeVolumeSlider.value) / 100;

      if (metronomeGain && masterAudioContext) {
        metronomeGain.gain.setTargetAtTime(
          value,
          masterAudioContext.currentTime,
          0.015,
        );
      }

      if (metronomeVolumeValue) {
        metronomeVolumeValue.textContent = `${metronomeVolumeSlider.value}%`;
      }
    });
  }
}

function setOscillatorVolume(oscillatorIndex, volume) {
  const clamped = Math.max(0, Math.min(1, volume));
  wasmCall("set_channel_volume", oscillatorIndex, clamped);
}

// -----------------------------------------------------------------------------
// INDEPENDENT OSCILLATOR WAVEFORMS AND HARMONICS
// -----------------------------------------------------------------------------

function createHarmonicControls(panel) {
  const container = panel.querySelector(".harmonic-controls");

  if (!container) return;

  // Avoid generating duplicate sliders.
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

function initWaveformControls() {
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

// -----------------------------------------------------------------------------
// EFFECT DEFINITIONS & WASM SYNCHRONIZATION
// -----------------------------------------------------------------------------

const EFFECT_DEFINITIONS = {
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

function createEffect(type) {
  if (!EFFECT_DEFINITIONS[type]) {
    throw new Error(`Unknown effect type: ${type}`);
  }

  return {
    id: `fx-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    type,
    name: EFFECT_DEFINITIONS[type].name,
    enabled: true,
    parameterValues: Object.fromEntries(
      EFFECT_DEFINITIONS[type].parameters.map((parameter) => [
        parameter.key,
        parameter.value,
      ]),
    ),
  };
}

function getEffectWasmParams(effect) {
  const v = effect.parameterValues;
  if (effect.type === "filter") {
    return [v.frequency ?? 5000, v.Q ?? 0.7, 0];
  }
  if (effect.type === "delay") {
    return [v.delayTime ?? 0.25, v.feedback ?? 0.3, v.mix ?? 0.35];
  }
  if (effect.type === "distortion") {
    return [v.amount ?? 180, v.mix ?? 0.7, 0];
  }
  if (effect.type === "reverb") {
    return [v.decay ?? 2, v.mix ?? 0.25, 0];
  }
  return [0, 0, 0];
}

function pushEffectSlotToWasm(oscillatorIndex, slot, effect) {
  const typeId = EFFECT_TYPE_IDS[effect.type] ?? 0;
  const [p1, p2, p3] = getEffectWasmParams(effect);
  wasmCall(
    "set_effect",
    oscillatorIndex,
    slot,
    typeId,
    effect.enabled ? 1 : 0,
    p1,
    p2,
    p3,
  );
}

function syncFxChainToWasm(oscillatorIndex) {
  wasmCall("clear_effects", oscillatorIndex);
  const chain = fxChains[oscillatorIndex];
  for (let slot = 0; slot < Math.min(chain.length, MAX_FX_SLOTS); slot++) {
    pushEffectSlotToWasm(oscillatorIndex, slot, chain[slot]);
  }
}

function setEffectParameter(oscillatorIndex, effect, key, value) {
  effect.parameterValues[key] = Number(value);
  const slot = fxChains[oscillatorIndex].indexOf(effect);
  if (slot !== -1 && slot < MAX_FX_SLOTS) {
    pushEffectSlotToWasm(oscillatorIndex, slot, effect);
  }
}

// -----------------------------------------------------------------------------
// FX USER INTERFACE
// -----------------------------------------------------------------------------

function initFxUI() {
  if (!fxSection) return;

  let tabsContainer = fxSection.querySelector(".fx-oscillator-tabs");

  if (!tabsContainer) {
    tabsContainer = document.createElement("div");
    tabsContainer.className = "fx-oscillator-tabs";
    fxSection.appendChild(tabsContainer);
  }

  let racksContainer = fxSection.querySelector(".fx-racks");

  if (!racksContainer) {
    racksContainer = document.createElement("div");
    racksContainer.className = "fx-racks";
    fxSection.appendChild(racksContainer);
  }

  tabsContainer.innerHTML = "";
  racksContainer.innerHTML = "";

  fxTabs = [];
  fxRacks = [];

  for (let i = 0; i < NUM_OSCILLATORS; i++) {
    const tab = document.createElement("button");

    tab.type = "button";
    tab.className = `fx-tab${i === 0 ? " active" : ""}`;
    tab.textContent = `Oscillator ${i + 1}`;
    tab.dataset.oscillator = String(i);

    tab.addEventListener("click", () => {
      selectFxOscillator(i);
    });

    tabsContainer.appendChild(tab);
    fxTabs.push(tab);

    const rack = document.createElement("div");

    rack.className = "fx-rack";
    rack.dataset.oscillator = String(i);

    if (i !== 0) {
      rack.hidden = true;
    }

    const heading = document.createElement("h3");
    heading.textContent = `Oscillator ${i + 1} Effects`;

    const list = document.createElement("div");
    list.className = "fx-list";

    rack.append(heading, list);
    racksContainer.appendChild(rack);

    fxRacks.push(rack);
  }

  let addRow = fxSection.querySelector(".fx-add-row");

  if (!addRow) {
    addRow = document.createElement("div");
    addRow.className = "fx-add-row";
    fxSection.appendChild(addRow);
  }

  addRow.innerHTML = "";

  fxAddSelect = document.createElement("select");
  fxAddSelect.setAttribute("aria-label", "Effect type");

  Object.entries(EFFECT_DEFINITIONS).forEach(([type, definition]) => {
    const option = document.createElement("option");

    option.value = type;
    option.textContent = definition.name;

    fxAddSelect.appendChild(option);
  });

  fxAddButton = document.createElement("button");
  fxAddButton.type = "button";
  fxAddButton.className = "fx-add-button";
  fxAddButton.textContent = "Add effect";

  fxAddButton.addEventListener("click", addSelectedEffect);

  addRow.append(fxAddSelect, fxAddButton);

  fxSettingsOverlay = fxSection.querySelector(
    "#fx-settings-overlay, .fx-settings-overlay",
  );

  if (!fxSettingsOverlay) {
    fxSettingsOverlay = document.createElement("div");
    fxSettingsOverlay.id = "fx-settings-overlay";
    fxSettingsOverlay.className = "fx-settings-overlay";

    fxSection.appendChild(fxSettingsOverlay);
  }

  fxSettingsOverlay.hidden = true;
  fxSettingsOverlay.innerHTML = "";

  const panel = document.createElement("div");
  panel.className = "fx-settings-panel";

  const header = document.createElement("div");
  header.className = "fx-settings-header";

  fxSettingsTitle = document.createElement("h3");
  fxSettingsTitle.id = "fx-settings-title";
  fxSettingsTitle.textContent = "Effect Settings";

  closeFxSettingsButton = document.createElement("button");
  closeFxSettingsButton.type = "button";
  closeFxSettingsButton.id = "close-fx-settings";
  closeFxSettingsButton.textContent = "×";

  closeFxSettingsButton.setAttribute("aria-label", "Close effect settings");

  closeFxSettingsButton.addEventListener("click", closeFxSettings);

  header.append(fxSettingsTitle, closeFxSettingsButton);

  fxSettingsContent = document.createElement("div");
  fxSettingsContent.id = "fx-settings-content";

  panel.append(header, fxSettingsContent);

  fxSettingsOverlay.appendChild(panel);

  renderFxRacks();
}

function selectFxOscillator(index) {
  activeFxOscillator = index;

  fxTabs.forEach((tab, tabIndex) => {
    tab.classList.toggle("active", tabIndex === index);
  });

  fxRacks.forEach((rack, rackIndex) => {
    rack.hidden = rackIndex !== index;
  });
}

async function addSelectedEffect() {
  if (!fxAddSelect) return;

  if (fxChains[activeFxOscillator].length >= MAX_FX_SLOTS) {
    if (recordingStatus) {
      recordingStatus.textContent = `Maximum of ${MAX_FX_SLOTS} effects per oscillator.`;
    }
    return;
  }

  try {
    await initAudio();

    if (masterAudioContext.state === "suspended") {
      await masterAudioContext.resume();
    }

    const effect = createEffect(fxAddSelect.value);

    fxChains[activeFxOscillator].push(effect);

    syncFxChainToWasm(activeFxOscillator);
    renderFxRacks();
  } catch (error) {
    console.error("Unable to add effect:", error);

    if (recordingStatus) {
      recordingStatus.textContent =
        "Unable to add effect. Check browser audio support.";
    }
  }
}

function renderFxRacks() {
  fxRacks.forEach((rack, oscillatorIndex) => {
    const list = rack.querySelector(".fx-list");

    if (!list) return;

    list.innerHTML = "";

    const chain = fxChains[oscillatorIndex];

    if (chain.length === 0) {
      const empty = document.createElement("p");

      empty.className = "empty-message";
      empty.textContent = "No effects added";

      list.appendChild(empty);
      return;
    }

    chain.forEach((effect, effectIndex) => {
      const item = document.createElement("div");

      item.className = "fx-item";
      item.dataset.effectId = effect.id;

      const title = document.createElement("strong");

      title.className = "fx-item-name";
      title.textContent = effect.name;

      const actions = document.createElement("div");
      actions.className = "fx-item-actions";

      const settingsButton = makeFxButton("Settings", () =>
        openFxSettings(oscillatorIndex, effect),
      );

      const bypassButton = makeFxButton(
        effect.enabled ? "Bypass" : "Enable",
        () => {
          effect.enabled = !effect.enabled;

          pushEffectSlotToWasm(oscillatorIndex, effectIndex, effect);
          renderFxRacks();
        },
      );

      const upButton = makeFxButton("↑", () =>
        moveEffect(oscillatorIndex, effectIndex, -1),
      );

      const downButton = makeFxButton("↓", () =>
        moveEffect(oscillatorIndex, effectIndex, 1),
      );

      const removeButton = makeFxButton("Remove", () =>
        removeEffect(oscillatorIndex, effectIndex),
      );

      upButton.disabled = effectIndex === 0;

      downButton.disabled = effectIndex === chain.length - 1;

      item.classList.toggle("bypassed", !effect.enabled);

      actions.append(
        settingsButton,
        bypassButton,
        upButton,
        downButton,
        removeButton,
      );

      item.append(title, actions);

      list.appendChild(item);
    });
  });
}

function makeFxButton(label, callback) {
  const button = document.createElement("button");

  button.type = "button";
  button.textContent = label;

  button.addEventListener("click", callback);

  return button;
}

function moveEffect(oscillatorIndex, effectIndex, direction) {
  const chain = fxChains[oscillatorIndex];

  const newIndex = effectIndex + direction;

  if (newIndex < 0 || newIndex >= chain.length) {
    return;
  }

  [chain[effectIndex], chain[newIndex]] = [chain[newIndex], chain[effectIndex]];

  syncFxChainToWasm(oscillatorIndex);
  renderFxRacks();
}

function removeEffect(oscillatorIndex, effectIndex) {
  const [effect] = fxChains[oscillatorIndex].splice(effectIndex, 1);

  syncFxChainToWasm(oscillatorIndex);

  if (activeFxSettings === effect) {
    closeFxSettings();
  }

  renderFxRacks();
}

function openFxSettings(oscillatorIndex, effect) {
  activeFxSettings = effect;

  selectFxOscillator(oscillatorIndex);

  fxSettingsTitle.textContent = `${effect.name} Settings`;

  fxSettingsContent.innerHTML = "";

  EFFECT_DEFINITIONS[effect.type].parameters.forEach((definition) => {
    const wrapper = document.createElement("label");

    wrapper.className = "fx-parameter";

    const heading = document.createElement("span");
    heading.textContent = `${definition.label}: `;

    const valueDisplay = document.createElement("span");

    const input = document.createElement("input");

    input.type = "range";
    input.min = String(definition.min);
    input.max = String(definition.max);
    input.step = String(definition.step);

    const currentValue =
      effect.parameterValues[definition.key] ?? definition.value;

    input.value = String(currentValue);

    valueDisplay.textContent = `${currentValue}${definition.unit || ""}`;

    input.addEventListener("input", () => {
      const value = Number(input.value);

      valueDisplay.textContent = `${value}${definition.unit || ""}`;

      setEffectParameter(oscillatorIndex, effect, definition.key, value);
    });

    wrapper.append(heading, valueDisplay, input);

    fxSettingsContent.appendChild(wrapper);
  });

  fxSettingsOverlay.hidden = false;
}

function closeFxSettings() {
  if (fxSettingsOverlay) {
    fxSettingsOverlay.hidden = true;
  }

  activeFxSettings = null;
}

// -----------------------------------------------------------------------------
// METRONOME
// -----------------------------------------------------------------------------

function initMetronome() {
  if (startMetronomeButton) {
    startMetronomeButton.addEventListener("click", startMetronome);
  }

  if (stopMetronomeButton) {
    stopMetronomeButton.addEventListener("click", stopMetronome);

    stopMetronomeButton.disabled = true;
  }
}

function playClick() {
  if (!masterAudioContext || !metronomeGain) return;

  const oscillator = masterAudioContext.createOscillator();
  const gain = masterAudioContext.createGain();

  const now = masterAudioContext.currentTime;

  oscillator.type = "sine";

  oscillator.frequency.setValueAtTime(1000, now);

  gain.gain.setValueAtTime(0.8, now);

  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);

  oscillator.connect(gain);
  gain.connect(metronomeGain);

  oscillator.start(now);
  oscillator.stop(now + 0.03);

  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
}

async function startMetronome() {
  if (!bpmInput || metronomeInterval !== null || isStartingMetronome) {
    return;
  }

  const bpm = Number(bpmInput.value);

  if (!Number.isInteger(bpm) || bpm < 1 || bpm > 300) {
    if (metronomeStatus) {
      metronomeStatus.textContent = "Enter a BPM between 1 and 300.";
    }

    return;
  }

  isStartingMetronome = true;

  if (startMetronomeButton) {
    startMetronomeButton.disabled = true;
  }

  try {
    await initAudio();

    if (masterAudioContext.state === "suspended") {
      await masterAudioContext.resume();
    }

    playClick();

    metronomeInterval = window.setInterval(playClick, 60000 / bpm);

    if (stopMetronomeButton) {
      stopMetronomeButton.disabled = false;
    }

    bpmInput.disabled = true;

    if (metronomeStatus) {
      metronomeStatus.textContent = `Playing at ${bpm} BPM`;
    }
  } catch (error) {
    console.error("Metronome startup error:", error);

    if (metronomeStatus) {
      metronomeStatus.textContent = "Unable to start the metronome.";
    }

    if (startMetronomeButton) {
      startMetronomeButton.disabled = false;
    }

    if (stopMetronomeButton) {
      stopMetronomeButton.disabled = true;
    }

    bpmInput.disabled = false;
  } finally {
    isStartingMetronome = false;
  }
}

function stopMetronome() {
  if (metronomeInterval !== null) {
    window.clearInterval(metronomeInterval);
  }

  metronomeInterval = null;

  if (startMetronomeButton) {
    startMetronomeButton.disabled = false;
  }

  if (stopMetronomeButton) {
    stopMetronomeButton.disabled = true;
  }

  if (bpmInput) {
    bpmInput.disabled = false;
  }

  if (metronomeStatus) {
    metronomeStatus.textContent = "Stopped";
  }
}

// -----------------------------------------------------------------------------
// RECORDING FORMATS AND MEDIARECORDER
// -----------------------------------------------------------------------------

const DEFAULT_FORMATS = [
  {
    value: "ogg",
    label: "Ogg (.ogg)",
    mimeType: "audio/ogg;codecs=opus",
    extension: "ogg",
  },
  {
    value: "m4a",
    label: "M4A (.m4a)",
    mimeType: "audio/mp4;codecs=mp4a.40.2",
    extension: "m4a",
  },
];

const WAV_FORMAT = {
  value: "wav",
  label: "WAV (.wav)",
  mimeType: "audio/wav",
  extension: "wav",
};

function initRecordingFormats() {
  if (!recordingFormatSelect) return;

  availableRecordingFormats = [];

  if (typeof MediaRecorder === "undefined") {
    recordingFormatSelect.innerHTML =
      '<option value="">Recording is not supported</option>';

    recordingFormatSelect.disabled = true;
    return;
  }

  availableRecordingFormats = DEFAULT_FORMATS.filter((format) =>
    MediaRecorder.isTypeSupported(format.mimeType),
  );

  recordingFormatSelect.innerHTML = "";

  if (availableRecordingFormats.length === 0) {
    recordingFormatSelect.innerHTML =
      '<option value="">No supported Ogg or M4A recording format</option>';

    recordingFormatSelect.disabled = true;
    return;
  }

  availableRecordingFormats.push(WAV_FORMAT);

  availableRecordingFormats.forEach((format) => {
    const option = document.createElement("option");

    option.value = format.value;
    option.textContent = format.label;

    recordingFormatSelect.appendChild(option);
  });

  recordingFormatSelect.disabled = false;
}

function initRecording() {
  if (startRecordingButton) {
    startRecordingButton.addEventListener("click", startRecording);
  }

  if (stopRecordingButton) {
    stopRecordingButton.addEventListener("click", stopRecording);

    stopRecordingButton.disabled = true;
  }
}

async function startRecording() {
  if (
    isStartingRecording ||
    (mediaRecorder && mediaRecorder.state !== "inactive")
  ) {
    return;
  }

  isStartingRecording = true;

  try {
    await initAudio();

    if (masterAudioContext.state === "suspended") {
      await masterAudioContext.resume();
    }

    const selectedFormat = availableRecordingFormats.find(
      (format) => format.value === recordingFormatSelect?.value,
    );

    if (!selectedFormat) {
      throw new Error("No supported recording format is selected.");
    }

    const nativeFormat =
      selectedFormat.value === "wav"
        ? availableRecordingFormats.find((format) => format.value !== "wav")
        : selectedFormat;

    if (!nativeFormat) {
      throw new Error(
        "A supported native format is required to create WAV output.",
      );
    }

    activeRecordingFormat = selectedFormat;

    recordedChunks = [];

    if (recordingUrl) {
      URL.revokeObjectURL(recordingUrl);
      recordingUrl = null;
    }

    mediaRecorder = new MediaRecorder(recordingDestination.stream, {
      mimeType: nativeFormat.mimeType,
    });

    mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        recordedChunks.push(event.data);
      }
    };

    mediaRecorder.onerror = (event) => {
      console.error("MediaRecorder error:", event.error || event);

      if (recordingStatus) {
        recordingStatus.textContent = "Recording error.";
      }

      if (startRecordingButton) {
        startRecordingButton.disabled = false;
      }

      if (stopRecordingButton) {
        stopRecordingButton.disabled = true;
      }

      if (recordingFormatSelect) {
        recordingFormatSelect.disabled = false;
      }
    };

    mediaRecorder.onstop = async () => {
      try {
        await saveRecording();
      } catch (error) {
        console.error("Unable to process recording:", error);

        if (recordingStatus) {
          recordingStatus.textContent = "Unable to process the recording.";
        }
      } finally {
        recordedChunks = [];

        if (startRecordingButton) {
          startRecordingButton.disabled = false;
        }

        if (stopRecordingButton) {
          stopRecordingButton.disabled = true;
        }

        if (recordingFormatSelect) {
          recordingFormatSelect.disabled = false;
        }
      }
    };

    mediaRecorder.start();

    if (startRecordingButton) {
      startRecordingButton.disabled = true;
    }

    if (stopRecordingButton) {
      stopRecordingButton.disabled = false;
    }

    if (recordingFormatSelect) {
      recordingFormatSelect.disabled = true;
    }

    if (recordingDownload) {
      recordingDownload.hidden = true;
    }

    if (recordingStatus) {
      recordingStatus.textContent = `Recording (${activeRecordingFormat.extension.toUpperCase()})`;
    }
  } catch (error) {
    console.error("Recording startup error:", error);

    if (recordingStatus) {
      recordingStatus.textContent =
        error.message || "Unable to start recording.";
    }

    if (startRecordingButton) {
      startRecordingButton.disabled = false;
    }

    if (stopRecordingButton) {
      stopRecordingButton.disabled = true;
    }

    if (recordingFormatSelect) {
      recordingFormatSelect.disabled = false;
    }
  } finally {
    isStartingRecording = false;
  }
}

function stopRecording() {
  if (!mediaRecorder || mediaRecorder.state !== "recording") {
    return;
  }

  mediaRecorder.stop();

  if (stopRecordingButton) {
    stopRecordingButton.disabled = true;
  }

  if (recordingStatus) {
    recordingStatus.textContent = "Processing recording...";
  }
}

async function saveRecording() {
  if (recordedChunks.length === 0) {
    throw new Error("The recorder produced no audio data.");
  }

  let blob;

  if (activeRecordingFormat.value === "wav") {
    const recordedBlob = new Blob(recordedChunks, {
      type: mediaRecorder.mimeType,
    });

    const arrayBuffer = await recordedBlob.arrayBuffer();

    const audioBuffer = await masterAudioContext.decodeAudioData(arrayBuffer);

    blob = bufferToWav(audioBuffer);
  } else {
    blob = new Blob(recordedChunks, {
      type: activeRecordingFormat.mimeType,
    });
  }

  if (recordingUrl) {
    URL.revokeObjectURL(recordingUrl);
  }

  recordingUrl = URL.createObjectURL(blob);

  if (recordingDownload) {
    recordingDownload.href = recordingUrl;

    recordingDownload.download = `recording.${activeRecordingFormat.extension}`;

    recordingDownload.hidden = false;
  }

  if (recordingStatus) {
    recordingStatus.textContent = "Recording ready to download.";
  }
}

// -----------------------------------------------------------------------------
// WAV ENCODER (16-BIT PCM)
// -----------------------------------------------------------------------------

function bufferToWav(buffer) {
  const channels = buffer.numberOfChannels;
  const bytesPerSample = 2;

  const dataLength = buffer.length * channels * bytesPerSample;

  const output = new ArrayBuffer(44 + dataLength);
  const view = new DataView(output);

  let offset = 0;

  const writeString = (value) => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset++, value.charCodeAt(i));
    }
  };

  const writeUint16 = (value) => {
    view.setUint16(offset, value, true);
    offset += 2;
  };

  const writeUint32 = (value) => {
    view.setUint32(offset, value, true);
    offset += 4;
  };

  writeString("RIFF");
  writeUint32(36 + dataLength);
  writeString("WAVE");

  writeString("fmt ");
  writeUint32(16);
  writeUint16(1);
  writeUint16(channels);
  writeUint32(buffer.sampleRate);

  writeUint32(buffer.sampleRate * channels * bytesPerSample);

  writeUint16(channels * bytesPerSample);
  writeUint16(16);

  writeString("data");
  writeUint32(dataLength);

  const channelData = Array.from({ length: channels }, (_, index) =>
    buffer.getChannelData(index),
  );

  for (let frame = 0; frame < buffer.length; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      let sample = channelData[channel][frame];

      if (!Number.isFinite(sample)) {
        sample = 0;
      }

      sample = Math.max(-1, Math.min(1, sample));

      view.setInt16(
        offset,
        sample < 0 ? sample * 0x8000 : sample * 0x7fff,
        true,
      );

      offset += 2;
    }
  }

  return new Blob([output], { type: "audio/wav" });
}

// -----------------------------------------------------------------------------
// PLAYING AND STOPPING NOTES (VIA DRIVER.WASM)
// -----------------------------------------------------------------------------

async function playNote(key) {
  key = String(key).toLowerCase();

  if (!notes[key] || activeNotes.has(key)) {
    return;
  }

  try {
    await initAudio();

    if (masterAudioContext.state === "suspended") {
      await masterAudioContext.resume();
    }

    // A key may have been released while audio initialization was pending.
    if (!activeKeys.has(key) || activeNotes.has(key)) {
      return;
    }

    const note = notes[key];
    const noteId = NOTE_IDS[key];

    for (let index = 0; index < NUM_OSCILLATORS; index++) {
      const waveId = WAVEFORM_IDS[oscillatorSettings[index].waveformType] ?? 0;
      wasmCall("note_on", index, noteId, note.frequency, 1.0, waveId);
    }

    activeNotes.add(key);

    updateKeyboard();
    updatePlayingNotes();
  } catch (error) {
    console.error("Unable to play note:", error);

    activeKeys.delete(key);
  }
}

function stopNote(key) {
  key = String(key).toLowerCase();

  activeKeys.delete(key);

  if (!activeNotes.has(key)) {
    return;
  }

  const noteId = NOTE_IDS[key];
  for (let index = 0; index < NUM_OSCILLATORS; index++) {
    wasmCall("note_off", index, noteId);
  }

  activeNotes.delete(key);

  updateKeyboard();
  updatePlayingNotes();
}

// -----------------------------------------------------------------------------
// KEYBOARD / DISPLAY CONTROLS
// -----------------------------------------------------------------------------

function initKeyboardControls() {
  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }

    if (
      event.target instanceof Element &&
      (event.target.closest("input, textarea, select") ||
        event.target.isContentEditable)
    ) {
      return;
    }

    const key = event.key.toLowerCase();

    if (!notes[key]) return;

    event.preventDefault();

    if (event.repeat || activeKeys.has(key)) {
      return;
    }

    activeKeys.add(key);

    playNote(key);
  });

  document.addEventListener("keyup", (event) => {
    const key = event.key.toLowerCase();

    if (notes[key]) {
      stopNote(key);
    }
  });
}

function updateKeyboard() {
  if (!pianoKeys) return;

  pianoKeys.forEach((button) => {
    const key = button.dataset.key;

    button.classList.toggle("active", activeNotes.has(key));
  });
}

function updatePlayingNotes() {
  if (!playingNotes) return;

  playingNotes.innerHTML = "";

  if (activeNotes.size === 0) {
    const message = document.createElement("span");

    message.className = "empty-message";
    message.textContent = "No notes playing";

    playingNotes.appendChild(message);

    return;
  }

  activeNotes.forEach((key) => {
    const indicator = document.createElement("div");

    indicator.className = "note-indicator";

    indicator.textContent = `${key.toUpperCase()} : ${notes[key].name}`;

    playingNotes.appendChild(indicator);
  });
}

// -----------------------------------------------------------------------------
// MOUSE / TOUCH PIANO CONTROLS
// -----------------------------------------------------------------------------

function initPointerControls() {
  if (!pianoKeys) return;

  pianoKeys.forEach((button) => {
    const key = button.dataset.key;

    if (!notes[key]) return;

    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();

      if (activeKeys.has(key)) return;

      activeKeys.add(key);

      if (button.setPointerCapture) {
        button.setPointerCapture(event.pointerId);
      }

      playNote(key);
    });

    button.addEventListener("pointerup", () => {
      stopNote(key);
    });

    button.addEventListener("pointercancel", () => {
      stopNote(key);
    });

    button.addEventListener("lostpointercapture", () => {
      stopNote(key);
    });
  });
}

// -----------------------------------------------------------------------------
// WINDOW EVENTS
// -----------------------------------------------------------------------------

function initWindowEvents() {
  window.addEventListener("blur", () => {
    for (let index = 0; index < NUM_OSCILLATORS; index++) {
      wasmCall("all_notes_off", index);
    }

    activeNotes.clear();
    activeKeys.clear();
    updateKeyboard();
    updatePlayingNotes();
  });

  window.addEventListener("pagehide", () => {
    if (recordingUrl) {
      URL.revokeObjectURL(recordingUrl);
      recordingUrl = null;
    }
  });
}

// -----------------------------------------------------------------------------
// APPLICATION STARTUP
// -----------------------------------------------------------------------------

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp, { once: true });
} else {
  initApp();
}
