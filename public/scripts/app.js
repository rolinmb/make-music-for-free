"use strict";

const notes = {
    q: { name: "C4", frequency: 261.63 },
    w: { name: "D4", frequency: 293.66 },
    e: { name: "E4", frequency: 329.63 },
    r: { name: "F4", frequency: 349.23 },
    t: { name: "G4", frequency: 392.00 },
    y: { name: "A4", frequency: 440.00 },
    u: { name: "B4", frequency: 493.88 },
    i: { name: "C5", frequency: 523.25 },
    o: { name: "D5", frequency: 587.33 }
};

const activeOscillators = new Map();

// AUDIO
let masterAudioContext = null;
let masterGain = null;

// UI ELEMENTS
let volumeSlider;
let volumeValue;

let waveformSelect;
let waveformType = "sine";
let waveformValue;
let customWaveformSection;
let resetWaveformButton;
let harmonicInputs;

let bpmInput;
let startMetronomeButton;
let stopMetronomeButton;
let metronomeStatus;
let metronomeInterval = null;

let playingNotes;
let pianoKeys;

// APPLICATION INITIALIZATION
function initApp() {
    console.log("Initializing application...");

    // Init relevant DOM element variables
    volumeSlider = document.getElementById("master-volume");
    volumeValue = document.getElementById("volume-value");

    waveformSelect = document.getElementById("waveform-type");
    waveformType = waveformSelect.value;
    waveformValue = document.getElementById("waveform-value");
    customWaveformSection = document.getElementById("custom-waveform-section");
    resetWaveformButton = document.getElementById("reset-waveform-button");
    harmonicInputs = Array.from({ length: 8 }, (_, i) => document.getElementById(`harmonic-${i + 1}`));

    bpmInput = document.getElementById("bpm-input");
    startMetronomeButton = document.getElementById("metronome-start-button");
    stopMetronomeButton = document.getElementById("metronome-stop-button");
    metronomeStatus = document.getElementById("metronome-status");

    playingNotes = document.getElementById("playing-notes");
    pianoKeys = document.querySelectorAll(".piano-key");

    // Register event listeners
    initVolumeControls();
    initWaveformSelect();
    initHarmonicControls();
    initMetronome();
    initKeyboardControls();
    initPointerControls();
    initWindowEvents();

    console.log("Application initialized.");
}

// AUDIO INITIALIZATION
function initAudio() {
    if (masterAudioContext) return;

    masterAudioContext = new AudioContext();

    masterGain = masterAudioContext.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(masterAudioContext.destination);
}

// PLAY NOTE
async function playNote(key) {
    key = key.toLowerCase();
    if (!notes[key] || activeOscillators.has(key)) {
        return;
    }

    initAudio();

    if (masterAudioContext.state === "suspended") {
        await masterAudioContext.resume();
    }

    const note = notes[key];
    const oscillator = masterAudioContext.createOscillator();
    const gain = masterAudioContext.createGain();

    applyWaveform(oscillator)
    oscillator.frequency.value = note.frequency;
    oscillator.connect(gain);
    gain.connect(masterGain);

    const now = masterAudioContext.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.3, now + 0.02);
    oscillator.start(now);

    activeOscillators.set(key, {
        oscillator,
        gain,
        note
    });

    updateKeyboard();
    updatePlayingNotes();
}

// STOP NOTE
function stopNote(key) {
    key = key.toLowerCase();
    const active = activeOscillators.get(key);
    if (!active) return;
    const now = masterAudioContext.currentTime;
    active.gain.gain.cancelScheduledValues(now);
    active.gain.gain.setTargetAtTime(0, now, 0.015);
    active.oscillator.stop(now + 0.08);
    activeOscillators.delete(key);
    updateKeyboard();
    updatePlayingNotes();
}

// UPDATE KEYBOARD DISPLAY
function updateKeyboard() {
    pianoKeys.forEach(button => {
        const key = button.dataset.key;
        button.classList.toggle(
            "active",
            activeOscillators.has(key)
        );
    });
}

// UPDATE PLAYING NOTES DISPLAY
function updatePlayingNotes() {
    playingNotes.innerHTML = "";

    if (activeOscillators.size === 0) {
        const message = document.createElement("span");
        message.className = "empty-message";
        message.textContent = "No notes playing";
        playingNotes.appendChild(message);
        return;
    }

    activeOscillators.forEach((active, key) => {
        const indicator = document.createElement("div");
        indicator.className = "note-indicator";
        indicator.textContent = `${key.toUpperCase()} : ${active.note.name}`;
        playingNotes.appendChild(indicator);
    });
}

// MASTER VOLUME CONTROLS
function initVolumeControls() {
    volumeSlider.addEventListener("input", () => {
        const volume = Number(volumeSlider.value) / 100;
        if (masterGain) {
            masterGain.gain.setTargetAtTime(
                volume,
                masterAudioContext.currentTime,
                0.015
            );
        }
        volumeValue.textContent = `${volumeSlider.value}%`;
    });
}

// OSCILLATOR WAVEFORMS
function createCustomWaveform(audioCtx) {
    const real = new Float32Array(9);
    const imag = new Float32Array(9);

    harmonicInputs.forEach((input, index) => {
        imag[index + 1] = Number(input.value);
    });

    return audioCtx.createPeriodicWave(real, imag, {
        disableNormalization: false
    });
}

// APPLY WAVEFORM TO OSCILLATOR
function applyWaveform(oscillator) {
    if (waveformType === "custom") {
        oscillator.setPeriodicWave(createCustomWaveform(masterAudioContext));
    } else {
        oscillator.type = waveformType;
    }
}

// UPDATE ALL ACTIVE OSCILLATORS
function updateActiveOscillators() {
    activeOscillators.forEach(active => {
        applyWaveform(active.oscillator);
    });
}

// UPDATE WAVEFORM DISPLAY
function updateWaveformDisplay() {
    waveformValue.textContent = waveformType.charAt(0).toUpperCase() + waveformType.slice(1);
    customWaveformSection.hidden = waveformType !== "custom";
}

// WAVEFORM SELECT
function initWaveformSelect() {
    waveformType = waveformSelect.value;
    waveformSelect.addEventListener("change", () => {
        waveformType = waveformSelect.value;
        updateWaveformDisplay();
        updateActiveOscillators();
    });
}

// HARMONIC CONTROLS
function initHarmonicControls() {
    harmonicInputs.forEach(input => {
        input.addEventListener("input", () => {
            if (waveformType === "custom") {
                updateActiveOscillators();
            }
        });
    });

    resetWaveformButton.addEventListener("click", () => {
        harmonicInputs.forEach((input, index) => {
            input.value = index === 0 ? 1 : 0;
        });
        updateActiveOscillators();
    });

}

// METRONOME INIT
function initMetronome() {
    startMetronomeButton.addEventListener("click", startMetronome);
    stopMetronomeButton.addEventListener("click", stopMetronome);
}

// METRONOME CLICK GENERATION
function playClick() {
    const metronomeOscillator = masterAudioContext.createOscillator();
    const metronomeGain = masterAudioContext.createGain();
    metronomeOscillator.type = "sine";
    metronomeOscillator.frequency.value = 1000;

    const now = masterAudioContext.currentTime;

    metronomeGain.gain.setValueAtTime(0.8, now);

    metronomeGain.gain.exponentialRampToValueAtTime(
        0.001,
        now + 0.03
    );

    metronomeOscillator.connect(metronomeGain);
    metronomeGain.connect(masterGain);

    metronomeOscillator.start(now);
    metronomeOscillator.stop(now + 0.03);

    metronomeOscillator.onended = () => {
        metronomeOscillator.disconnect();
        metronomeGain.disconnect();
    };
}

// START METRONOME
async function startMetronome() {
    const bpm = Number(bpmInput.value);

    if (!Number.isInteger(bpm) || bpm < 1 || bpm > 300) {
        metronomeStatus.textContent = "Enter a BPM between 1 and 300.";
        return;
    }

    if (metronomeInterval !== null) {
        return;
    }

    initAudio();

    if (masterAudioContext.state === "suspended") {
        await masterAudioContext.resume();
    }

    const interval = 60000 / bpm;

    playClick();

    metronomeInterval = setInterval(() => {
        playClick();
    }, interval);

    startMetronomeButton.disabled = true;
    stopMetronomeButton.disabled = false;
    bpmInput.disabled = true;
    metronomeStatus.textContent = `Playing at ${bpm} BPM`;
}

// STOP METRONOME
function stopMetronome() {
    clearInterval(metronomeInterval);
    metronomeInterval = null;
    startMetronomeButton.disabled = false;
    stopMetronomeButton.disabled = true;
    bpmInput.disabled = false;
    metronomeStatus.textContent = "Stopped";
}

// COMPUTER KEYBOARD CONTROLS
function initKeyboardControls() {
    document.addEventListener("keydown", event => {
        if (event.ctrlKey || event.altKey || event.metaKey) return;
        const key = event.key.toLowerCase();
        if (!notes[key]) return;
        event.preventDefault();
        if (event.repeat) return;
        playNote(key);
    });

    document.addEventListener("keyup", event => {
        stopNote(event.key);
    });
}

// MOUSE / TOUCH CONTROLS
function initPointerControls() {
    pianoKeys.forEach(button => {
        const key = button.dataset.key;

        button.addEventListener("pointerdown", event => {
            event.preventDefault();
            button.setPointerCapture(event.pointerId);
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

// WINDOW EVENTS
function initWindowEvents() {
    window.addEventListener("blur", () => {
        for (const key of activeOscillators.keys()) {
            stopNote(key);
        }
    });
}

// WAIT FOR DOM
document.addEventListener("DOMContentLoaded", initApp);