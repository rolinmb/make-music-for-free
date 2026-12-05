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
let audioContext = null;
let masterGain = null;

// UI ELEMENTS
let volumeSlider;
let volumeValue;

let waveformSelect;
let waveformType = "sine";
let waveformValue;

let playingNotes;
let pianoKeys;

// APPLICATION INITIALIZATION
function initApp() {
    console.log("Initializing application...");

    // Get DOM elements
    volumeSlider = document.getElementById("master-volume");
    volumeValue = document.getElementById("volume-value");

    waveformSelect = document.getElementById("waveform-type");
    waveformType = waveformSelect.value;
    waveformValue = document.getElementById("waveform-value");

    playingNotes = document.getElementById("playing-notes");
    pianoKeys = document.querySelectorAll(".piano-key");

    // Register event listeners
    initVolumeControls();
    initWaveformSelect();
    initKeyboardControls();
    initPointerControls();
    initWindowEvents();

    console.log("Application initialized.");
}

// AUDIO INITIALIZATION
function initAudio() {
    if (audioContext) return;

    audioContext = new AudioContext();

    masterGain = audioContext.createGain();
    masterGain.gain.value = 0.5;
    masterGain.connect(audioContext.destination);
}

// PLAY NOTE
async function playNote(key) {
    key = key.toLowerCase();

    if (!notes[key] || activeOscillators.has(key)) {
        return;
    }

    initAudio();

    if (audioContext.state === "suspended") {
        await audioContext.resume();
    }

    const note = notes[key];

    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.type = waveformType;
    oscillator.frequency.value = note.frequency;

    oscillator.connect(gain);
    gain.connect(masterGain);

    const now = audioContext.currentTime;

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

    const now = audioContext.currentTime;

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
        indicator.textContent =
            `${key.toUpperCase()} : ${active.note.name}`;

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
                audioContext.currentTime,
                0.015
            );
        }

        volumeValue.textContent = `${volumeSlider.value}%`;
    });
}

function initWaveformSelect() {
    waveformType = waveformSelect.value;

    waveformSelect.addEventListener("change", () => {
        waveformType = waveformSelect.value;

        activeOscillators.forEach(active => {
            active.oscillator.type = waveformType;
        });
    });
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