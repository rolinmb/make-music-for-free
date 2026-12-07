"use strict";

// KEYBOARD NOTES MAPPING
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

// MASTER AUDIO CONTEXT
let masterAudioContext = null;
let masterGain = null;

// METRONOME GAIN
let metronomeGain = null;

// AUDIO RECORDING
let recordingDestination = null;
let mediaRecorder = null;
let recordedChunks = [];
let recordingUrl = null;
let recordingFormatSelect;
let startRecordingButton;
let stopRecordingButton;
let recordingDownload;
let recordingStatus;
let availableRecordingFormats = [];
let activeRecordingFormat = null;

// MASTER GAIN ELEMENTS
let masterVolumeSlider;
let masterVolumeValue;

// CUSTOM WAVEFORM ELEMENTS
let waveformSelect;
let waveformType = "sine";
let waveformValue;
let customWaveformSection;
let resetWaveformButton;
let harmonicInputs;

// METRONOME ELEMENTS
let bpmInput;
let metronomeVolumeSlider;
let metronomeVolumeValue;
let startMetronomeButton;
let stopMetronomeButton;
let metronomeStatus;
let metronomeInterval = null;

// KEYBOARD ELEMENTS
let playingNotes;
let pianoKeys;

// APPLICATION INITIALIZATION
function initApp() {
    console.log("Initializing application...");

    determineStylesheet();

    // Init relevant DOM element variables
    masterVolumeSlider = document.getElementById("master-volume");
    masterVolumeValue = document.getElementById("master-volume-value");

    waveformSelect = document.getElementById("waveform-type");
    waveformType = waveformSelect.value;
    waveformValue = document.getElementById("waveform-value");
    customWaveformSection = document.getElementById("custom-waveform-section");
    resetWaveformButton = document.getElementById("reset-waveform-button");
    harmonicInputs = Array.from({ length: 8 },
        (_, i) => document.getElementById(`harmonic-${i + 1}`)
    );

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

    playingNotes = document.getElementById("playing-notes");
    pianoKeys = document.querySelectorAll(".piano-key");

    // Register event listeners
    initVolumeControls();
    initWaveformSelect();
    initHarmonicControls();
    initMetronome();
    initRecordingFormats();
    initRecording();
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

    metronomeGain = masterAudioContext.createGain();
    metronomeGain.gain.value = 0.8;
    metronomeGain.connect(masterAudioContext.destination);

    recordingDestination = masterAudioContext.createMediaStreamDestination();
    masterGain.connect(recordingDestination);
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
    masterVolumeSlider.addEventListener("input", () => {
        const masterVolume = Number(masterVolumeSlider.value) / 100;
        if (masterGain) {
            masterGain.gain.setTargetAtTime(
                masterVolume,
                masterAudioContext.currentTime,
                0.015
            );
        }
        masterVolumeValue.textContent = `${masterVolumeSlider.value}%`;
    });

    metronomeVolumeSlider.addEventListener("input", () => {
        const metronomeVolume = Number(metronomeVolumeSlider.value) / 100;
        if (masterGain && metronomeGain) {
            metronomeGain.gain.setTargetAtTime(
                metronomeVolume,
                masterAudioContext.currentTime,
                0.015
            );
        }
        metronomeVolumeValue.textContent = `${metronomeVolumeSlider.value}%`;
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
    const clickOscillator = masterAudioContext.createOscillator();
    const clickGain = masterAudioContext.createGain();

    clickOscillator.type = "sine";
    clickOscillator.frequency.value = 1000;

    const now = masterAudioContext.currentTime;

    clickGain.gain.setValueAtTime(0.8, now);
    clickGain.gain.exponentialRampToValueAtTime(
        0.001,
        now + 0.03
    );

    clickOscillator.connect(clickGain);
    clickGain.connect(metronomeGain);

    clickOscillator.start(now);
    clickOscillator.stop(now + 0.03);

    clickOscillator.onended = () => {
        clickOscillator.disconnect();
        clickGain.disconnect();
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

// AVAILABLE RECORDING FORMATS DETECTION INITILIZATION
function initRecordingFormats() {
    availableRecordingFormats = [];

    if (typeof MediaRecorder === "undefined") {
        recordingFormatSelect.innerHTML =
            '<option value="">Recording is not supported</option>';
        recordingFormatSelect.disabled = true;
        return;
    }

    const formats = [{
            value: "ogg",
            label: "Ogg (.ogg)",
            mimeType: "audio/ogg;codecs=opus",
            extension: "ogg"
        },
        {
            value: "m4a",
            label: "M4A (.m4a)",
            mimeType: "audio/mp4;codecs=mp4a.40.2",
            extension: "m4a"
        }
    ];

    availableRecordingFormats = formats.filter(format =>
        MediaRecorder.isTypeSupported(format.mimeType)
    );

    recordingFormatSelect.innerHTML = "";

    if (availableRecordingFormats.length === 0) {
        recordingFormatSelect.innerHTML =
            '<option value="">No supported recording formats</option>';
        recordingFormatSelect.disabled = true;
        return;
    }

    availableRecordingFormats.forEach(format => {
        const option = document.createElement("option");

        option.value = format.value;
        option.textContent = format.label;

        recordingFormatSelect.appendChild(option);
    });

    recordingFormatSelect.disabled = false;
}

// RECORDING INITIALIZATION
function initRecording() {
    startRecordingButton.addEventListener("click", startRecording);
    stopRecordingButton.addEventListener("click", stopRecording);
}

// START RECORDING
async function startRecording() {
    initAudio();

    if (masterAudioContext.state === "suspended") {
        await masterAudioContext.resume();
    }

    const selectedFormat = availableRecordingFormats.find(
        format => format.value === recordingFormatSelect.value
    );

    if (!selectedFormat) {
        recordingStatus.textContent = "No supported recording format selected or there are no supported recording formats available.";
        return;
    }

    if (mediaRecorder && mediaRecorder.state !== "inactive") {
        return;
    }

    activeRecordingFormat = selectedFormat;
    recordedChunks = [];

    mediaRecorder = new MediaRecorder(
        recordingDestination.stream, { mimeType: activeRecordingFormat.mimeType }
    );

    mediaRecorder.ondataavailable = event => {
        if (event.data.size > 0) {
            recordedChunks.push(event.data);
        }
    };

    mediaRecorder.onstop = () => {
        saveRecording();
    }

    mediaRecorder.onerror = event => {
        recordingStatus.textContent = "Recording error.";
        console.error("MediaRecorder error:", event.error);

        startRecordingButton.disabled = false;
        stopRecordingButton.disabled = true;
        recordingFormatSelect.disabled = false;
    };

    mediaRecorder.start();

    startRecordingButton.disabled = true;
    stopRecordingButton.disabled = false;
    recordingDownload.hidden = true;

    document.getElementById("recording-status").textContent = `Recording (${activeRecordingFormat.extension.toUpperCase()})`;
}

// STOP RECORDING
function stopRecording() {
    if (!mediaRecorder || mediaRecorder.state !== "recording") {
        return;
    }

    mediaRecorder.stop();

    startRecordingButton.disabled = false;
    stopRecordingButton.disabled = true;

    recordingStatus.textContent = "Processing recording...";
}

// SAVE RECORDING
function saveRecording() {
    const blob = new Blob(recordedChunks, {
        type: activeRecordingFormat.mimeType
    });

    if (recordingUrl) {
        URL.revokeObjectURL(recordingUrl);
    }

    recordingUrl = URL.createObjectURL(blob);

    recordingDownload.href = recordingUrl;
    recordingDownload.download = `recording.${activeRecordingFormat.extension}`;
    recordingDownload.hidden = false;

    recordingStatus.textContent = "Recording ready to download.";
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

// BROWSER-SPECIFIC STYLESHEET DELIVERY
function determineStylesheet() {
    const uAgent = navigator.userAgent;
    let style = "./styles/horizontal_index.css";

    if (uAgent.includes("Chrome/") || uAgent.includes("Edg/") || uAgent.includes("Safari/")) {
        style = "./styles/vertical_index.css"
    }
    document.getElementById("stylesheet").href = style;
}

// WAIT FOR DOM
document.addEventListener("DOMContentLoaded", initApp);