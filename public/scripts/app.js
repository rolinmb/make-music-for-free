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

const HARMONIC_NAMES = ["H1", "H2", "H3", "H4", "H5", "H6", "H7", "H8"];

const NUM_OSCILLATORS = 3;
const NUM_HARMONICS = 8;

const DEFAULT_HARMONICS = [1, 0, 0, 0, 0, 0, 0, 0];

const oscillatorSettings = Array.from({ length: NUM_OSCILLATORS }, () => ({
  waveformType: "sine",
  harmonics: [...DEFAULT_HARMONICS],
}));

// Each index maps to oscillatorGains.osc1 / osc2 / osc3 respectively.
const fxChains = Array.from({ length: NUM_OSCILLATORS }, () => []);

const fxRouterConnections = Array.from({ length: NUM_OSCILLATORS }, () => []);

const activeOscillators = new Map();
const activeKeys = new Set();

// -----------------------------------------------------------------------------
// AUDIO GRAPH STATE
// -----------------------------------------------------------------------------

let masterAudioContext = null;
let masterGain = null;
let oscillatorGains = {};
let metronomeGain = null;
let recordingDestination = null;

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
// RECORDING FORMATS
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

// -----------------------------------------------------------------------------
// APP INITIALIZATION
// -----------------------------------------------------------------------------

async function initApp() {
  await Promise.all(
    Array.from(document.styleSheets).map((sheet) => {
      if (sheet.href) {
        return new Promise((resolve) => {
          if (sheet.cssRules) {
            resolve();
            return;
          }

          sheet.ownerNode.addEventListener("load", resolve, { once: true });

          sheet.ownerNode.addEventListener("error", resolve, { once: true });
        });
      }
      return Promise.resolve();
    }),
  );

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
// SHARED AUDIO CONTEXT AND SIGNAL ROUTING
// -----------------------------------------------------------------------------

function initAudio() {
  if (masterAudioContext) return;

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;

  if (!AudioContextClass) {
    throw new Error("This browser does not support the Web Audio API.");
  }

  masterAudioContext = new AudioContextClass();

  oscillatorGains.osc1 = masterAudioContext.createGain();
  oscillatorGains.osc2 = masterAudioContext.createGain();
  oscillatorGains.osc3 = masterAudioContext.createGain();

  oscillatorGains.osc1.gain.value = getSliderGain(
    oscillatorVolumeSliders[0],
    0.8,
  );

  oscillatorGains.osc2.gain.value = getSliderGain(
    oscillatorVolumeSliders[1],
    0,
  );

  oscillatorGains.osc3.gain.value = getSliderGain(
    oscillatorVolumeSliders[2],
    0,
  );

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

  // Empty FX chains initially route directly to master gain.
  for (let i = 0; i < NUM_OSCILLATORS; i++) {
    rebuildFxChain(i);
  }
}

function getOscillatorGain(index) {
  return oscillatorGains[`osc${index + 1}`];
}

function rebuildFxChain(oscillatorIndex) {
  if (!masterAudioContext || !masterGain) return;

  if (oscillatorIndex < 0 || oscillatorIndex >= NUM_OSCILLATORS) {
    return;
  }

  const source = getOscillatorGain(oscillatorIndex);

  if (!source) return;

  // Disconnect only connections owned by this FX router.
  for (const connection of fxRouterConnections[oscillatorIndex]) {
    try {
      connection.source.disconnect(connection.destination);
    } catch (_) {
      // Connection may already have been disconnected.
    }
  }

  fxRouterConnections[oscillatorIndex] = [];

  let previousNode = source;

  for (const effect of fxChains[oscillatorIndex]) {
    if (!effect.enabled) continue;

    connectRouted(previousNode, effect.input, oscillatorIndex);

    previousNode = effect.output;
  }

  connectRouted(previousNode, masterGain, oscillatorIndex);
}

function connectRouted(source, destination, oscillatorIndex) {
  source.connect(destination);

  fxRouterConnections[oscillatorIndex].push({
    source,
    destination,
  });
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

      setOscillatorVolume(`osc${index + 1}`, value);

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

function setOscillatorVolume(oscillatorName, volume) {
  const gainNode = oscillatorGains[oscillatorName];

  if (!gainNode || !masterAudioContext) return;

  gainNode.gain.setTargetAtTime(
    Math.max(0, Math.min(1, volume)),
    masterAudioContext.currentTime,
    0.015,
  );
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

// Expected panel structure:
// .oscillator-waveform[data-oscillator="0"], [data-oscillator="1"], etc.

function initWaveformControls() {
  waveformPanels.forEach((panel, panelPosition) => {
    const index = getPanelOscillatorIndex(panel, panelPosition);

    const select = panel.querySelector(".waveform-type, select[data-waveform]");

    const display = panel.querySelector(
      ".waveform-value, [data-waveform-value]",
    );

    const customSection = panel.querySelector(".custom-waveform-section");

    // Generate the eight harmonic sliders before retrieving them.
    createHarmonicControls(panel);

    const harmonicInputs = getHarmonicInputs(panel);

    const resetButton = panel.querySelector(
      ".reset-waveform, [data-reset-harmonics]",
    );

    if (select) {
      select.value = oscillatorSettings[index].waveformType;

      select.addEventListener("change", () => {
        const allowed = ["sine", "square", "sawtooth", "triangle", "custom"];

        oscillatorSettings[index].waveformType = allowed.includes(select.value)
          ? select.value
          : "sine";

        updateWaveformPanel(panel, index);

        updateActiveOscillators(index);
      });
    }

    harmonicInputs.forEach((input, harmonicIndex) => {
      input.dataset.harmonicIndex = String(harmonicIndex);

      input.value = String(
        oscillatorSettings[index].harmonics[harmonicIndex] ?? 0,
      );

      input.addEventListener("input", () => {
        oscillatorSettings[index].harmonics[harmonicIndex] = Number(
          input.value,
        );

        if (oscillatorSettings[index].waveformType === "custom") {
          updateActiveOscillators(index);
        }
      });
    });

    if (resetButton) {
      resetButton.addEventListener("click", () => {
        oscillatorSettings[index].harmonics = [...DEFAULT_HARMONICS];

        harmonicInputs.forEach((input, harmonicIndex) => {
          input.value = String(DEFAULT_HARMONICS[harmonicIndex]);
        });

        if (oscillatorSettings[index].waveformType === "custom") {
          updateActiveOscillators(index);
        }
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

function createCustomWaveform(audioContext, oscillatorIndex) {
  const real = new Float32Array(NUM_HARMONICS + 1);
  const imag = new Float32Array(NUM_HARMONICS + 1);

  oscillatorSettings[oscillatorIndex].harmonics.forEach((value, index) => {
    imag[index + 1] = Number(value) || 0;
  });

  return audioContext.createPeriodicWave(real, imag, {
    disableNormalization: false,
  });
}

function applyWaveform(oscillator, oscillatorIndex) {
  const type = oscillatorSettings[oscillatorIndex].waveformType;

  if (type === "custom") {
    oscillator.setPeriodicWave(
      createCustomWaveform(masterAudioContext, oscillatorIndex),
    );
  } else {
    oscillator.type = type;
  }
}

function updateActiveOscillators(onlyIndex = null) {
  activeOscillators.forEach((activeVoices) => {
    activeVoices.forEach((voice, voiceIndex) => {
      if (onlyIndex === null || voiceIndex === onlyIndex) {
        applyWaveform(voice.osc, voiceIndex);
      }
    });
  });
}

// -----------------------------------------------------------------------------
// EFFECT CREATION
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
  if (!masterAudioContext) {
    throw new Error("Initialize audio before adding an effect.");
  }

  if (!EFFECT_DEFINITIONS[type]) {
    throw new Error(`Unknown effect type: ${type}`);
  }

  const context = masterAudioContext;

  const input = context.createGain();
  const output = context.createGain();

  const effect = {
    id: `fx-${Date.now()}-${Math.random().toString(16).slice(2)}`,

    type,

    name: EFFECT_DEFINITIONS[type].name,

    input,
    output,

    enabled: true,

    parameters: {},

    parameterValues: Object.fromEntries(
      EFFECT_DEFINITIONS[type].parameters.map((parameter) => [
        parameter.key,
        parameter.value,
      ]),
    ),

    nodes: [],

    destroy() {
      this.nodes.forEach((node) => {
        try {
          node.disconnect();
        } catch (_) {}
      });

      try {
        this.input.disconnect();
      } catch (_) {}

      try {
        this.output.disconnect();
      } catch (_) {}
    },
  };

  if (type === "filter") {
    const filter = context.createBiquadFilter();

    filter.type = "lowpass";
    filter.frequency.value = 5000;
    filter.Q.value = 0.7;

    input.connect(filter);
    filter.connect(output);

    effect.nodes.push(filter);

    effect.parameters.frequency = filter.frequency;
    effect.parameters.Q = filter.Q;

    effect.filter = filter;
  } else if (type === "delay") {
    const delay = context.createDelay(2);
    const feedback = context.createGain();
    const wet = context.createGain();
    const dry = context.createGain();

    delay.delayTime.value = 0.25;
    feedback.gain.value = 0.3;
    wet.gain.value = 0.35;
    dry.gain.value = 0.65;

    input.connect(dry);
    dry.connect(output);

    input.connect(delay);
    delay.connect(wet);
    wet.connect(output);

    delay.connect(feedback);
    feedback.connect(delay);

    effect.nodes.push(delay, feedback, wet, dry);

    effect.parameters.delayTime = delay.delayTime;
    effect.parameters.feedback = feedback.gain;
    effect.parameters.mix = wet.gain;

    effect.delay = delay;
    effect.feedback = feedback;
    effect.wet = wet;
    effect.dry = dry;
  } else if (type === "distortion") {
    const shaper = context.createWaveShaper();
    const wet = context.createGain();
    const dry = context.createGain();

    shaper.oversample = "4x";
    shaper.curve = makeDistortionCurve(180);

    wet.gain.value = 0.7;
    dry.gain.value = 0.3;

    input.connect(dry);
    dry.connect(output);

    input.connect(shaper);
    shaper.connect(wet);
    wet.connect(output);

    effect.nodes.push(shaper, wet, dry);

    effect.parameters.amount = {
      set value(value) {
        shaper.curve = makeDistortionCurve(value);
      },

      get value() {
        return 180;
      },
    };

    effect.parameters.mix = wet.gain;

    effect.shaper = shaper;
    effect.wet = wet;
    effect.dry = dry;
  } else if (type === "reverb") {
    const convolver = context.createConvolver();
    const wet = context.createGain();
    const dry = context.createGain();

    convolver.buffer = createImpulseResponse(context, 2);

    wet.gain.value = 0.25;
    dry.gain.value = 0.75;

    input.connect(dry);
    dry.connect(output);

    input.connect(convolver);
    convolver.connect(wet);
    wet.connect(output);

    effect.nodes.push(convolver, wet, dry);

    effect.parameters.decay = {
      set value(value) {
        convolver.buffer = createImpulseResponse(context, value);
      },

      get value() {
        return 2;
      },
    };

    effect.parameters.mix = wet.gain;

    effect.convolver = convolver;
    effect.wet = wet;
    effect.dry = dry;
  }

  return effect;
}

function makeDistortionCurve(amount) {
  const samples = 44100;
  const curve = new Float32Array(samples);

  const k = Math.max(0, Number(amount) || 0);
  const deg = Math.PI / 180;

  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;

    curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
  }

  return curve;
}

function createImpulseResponse(context, duration) {
  const length = Math.max(1, Math.floor(context.sampleRate * duration));

  const impulse = context.createBuffer(2, length, context.sampleRate);

  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);

    for (let i = 0; i < length; i++) {
      const fade = Math.pow(1 - i / length, 2.5);

      data[i] = (Math.random() * 2 - 1) * fade;
    }
  }

  return impulse;
}

function setEffectParameter(effect, key, value) {
  effect.parameterValues[key] = Number(value);

  if (effect.type === "distortion" && key === "amount") {
    effect.shaper.curve = makeDistortionCurve(value);
    return;
  }

  if (effect.type === "reverb" && key === "decay") {
    effect.convolver.buffer = createImpulseResponse(masterAudioContext, value);

    return;
  }

  const parameter = effect.parameters[key];

  if (!parameter) return;

  const now = masterAudioContext.currentTime;

  if (typeof parameter.setTargetAtTime === "function") {
    parameter.setTargetAtTime(Number(value), now, 0.015);
  } else {
    parameter.value = Number(value);
  }

  // Keep dry/wet levels balanced for parallel effects.
  if (
    (effect.type === "delay" ||
      effect.type === "distortion" ||
      effect.type === "reverb") &&
    key === "mix"
  ) {
    effect.dry.gain.setTargetAtTime(1 - Number(value), now, 0.015);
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

  try {
    initAudio();

    if (masterAudioContext.state === "suspended") {
      await masterAudioContext.resume();
    }

    const effect = createEffect(fxAddSelect.value);

    fxChains[activeFxOscillator].push(effect);

    rebuildFxChain(activeFxOscillator);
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

          rebuildFxChain(oscillatorIndex);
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

  rebuildFxChain(oscillatorIndex);
  renderFxRacks();
}

function removeEffect(oscillatorIndex, effectIndex) {
  const [effect] = fxChains[oscillatorIndex].splice(effectIndex, 1);

  rebuildFxChain(oscillatorIndex);

  if (activeFxSettings === effect) {
    closeFxSettings();
  }

  effect.destroy();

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

      setEffectParameter(effect, definition.key, value);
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
    initAudio();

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
// Only OGG and M4A are offered as native formats.
// WAV is generated by decoding one of those supported native formats.
// WebM is never offered or downloaded.
// -----------------------------------------------------------------------------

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

// -----------------------------------------------------------------------------
// START RECORDING
// -----------------------------------------------------------------------------

async function startRecording() {
  if (
    isStartingRecording ||
    (mediaRecorder && mediaRecorder.state !== "inactive")
  ) {
    return;
  }

  isStartingRecording = true;

  try {
    initAudio();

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

// -----------------------------------------------------------------------------
// STOP RECORDING
// -----------------------------------------------------------------------------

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

// -----------------------------------------------------------------------------
// SAVE RECORDING
// -----------------------------------------------------------------------------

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

  // RIFF header
  writeString("RIFF");
  writeUint32(36 + dataLength);
  writeString("WAVE");

  // Format chunk
  writeString("fmt ");
  writeUint32(16);
  writeUint16(1);
  writeUint16(channels);
  writeUint32(buffer.sampleRate);

  writeUint32(buffer.sampleRate * channels * bytesPerSample);

  writeUint16(channels * bytesPerSample);
  writeUint16(16);

  // Data chunk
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
// PLAYING AND STOPPING NOTES
// -----------------------------------------------------------------------------

async function playNote(key) {
  key = String(key).toLowerCase();

  if (!notes[key] || activeOscillators.has(key)) {
    return;
  }

  try {
    initAudio();

    if (masterAudioContext.state === "suspended") {
      await masterAudioContext.resume();
    }

    // A key may have been released while resume() was pending.
    if (!activeKeys.has(key) || activeOscillators.has(key)) {
      return;
    }

    const note = notes[key];
    const voices = [];

    const now = masterAudioContext.currentTime;

    for (let index = 0; index < NUM_OSCILLATORS; index++) {
      const oscillator = masterAudioContext.createOscillator();

      const noteGain = masterAudioContext.createGain();

      applyWaveform(oscillator, index);

      oscillator.frequency.setValueAtTime(note.frequency, now);

      oscillator.connect(noteGain);

      noteGain.connect(getOscillatorGain(index));

      noteGain.gain.setValueAtTime(0, now);

      noteGain.gain.linearRampToValueAtTime(0.3, now + 0.02);

      oscillator.start(now);

      voices.push({
        osc: oscillator,
        gain: noteGain,
      });
    }

    activeOscillators.set(key, voices);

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

  const voices = activeOscillators.get(key);

  if (!voices || !masterAudioContext) {
    return;
  }

  const now = masterAudioContext.currentTime;

  voices.forEach(({ osc, gain }) => {
    gain.gain.cancelScheduledValues(now);

    gain.gain.setTargetAtTime(0, now, 0.015);

    try {
      osc.stop(now + 0.08);
    } catch (_) {
      // Oscillator may already have stopped.
    }

    osc.onended = () => {
      try {
        osc.disconnect();
      } catch (_) {}

      try {
        gain.disconnect();
      } catch (_) {}
    };
  });

  activeOscillators.delete(key);

  updateKeyboard();
  updatePlayingNotes();
}

// -----------------------------------------------------------------------------
// KEYBOARD / DISPLAY CONTROLS
// -----------------------------------------------------------------------------

function initKeyboardControls() {
  document.addEventListener("keydown", (event) => {
    // Ignore keyboard shortcuts involving modifier keys.
    if (event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }

    // Ignore keyboard input when typing in editable elements.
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

// -----------------------------------------------------------------------------
// UPDATE PIANO KEY DISPLAY
// -----------------------------------------------------------------------------

function updateKeyboard() {
  if (!pianoKeys) return;

  pianoKeys.forEach((button) => {
    const key = button.dataset.key;

    button.classList.toggle("active", activeOscillators.has(key));
  });
}

// -----------------------------------------------------------------------------
// UPDATE PLAYING NOTES PANEL
// -----------------------------------------------------------------------------

function updatePlayingNotes() {
  if (!playingNotes) return;

  playingNotes.innerHTML = "";

  if (activeOscillators.size === 0) {
    const message = document.createElement("span");

    message.className = "empty-message";
    message.textContent = "No notes playing";

    playingNotes.appendChild(message);

    return;
  }

  activeOscillators.forEach((voices, key) => {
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
    for (const key of Array.from(activeOscillators.keys())) {
      stopNote(key);
    }

    activeKeys.clear();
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

document.addEventListener("DOMContentLoaded", initApp);
