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

// KEYBOARD ELEMENTS
let playingNotes;
let pianoKeys;

// Default app has one oscillator active, but user can use up to 3
const NUM_OSCILLATORS = 3;
const NUM_HARMONICS = 8;

const oscillatorSettings = Array.from({ length: NUM_OSCILLATORS },
    () => ({
        waveformType: "sine",
        harmonics: [1, 0, 0, 0, 0, 0, 0, 0]
    })
);

let waveformPanels;

// FX CHAINS
const fxChains = Array.from({ length: NUM_OSCILLATORS },
    () => []
);

const fxRouterConnections = Array.from({ length: NUM_OSCILLATORS },
    () => []
);

const activeOscillators = new Map();
const activeKeys = new Set();

// FX INTERFACE ELEMENTS
let fxSection;
let fxTabs;
let fxRacks;
let fxSettingsOverlay;
let fxSettingsTitle;
let fxSettingsContent;
let closeFxSettingsButton;

let activeFxOscillator = 0;
let activeFxSettings = null;

// MASTER AUDIO CONTEXT
let masterAudioContext = null;
let masterGain = null;

// MASTER GAIN ELEMENTS
let masterVolumeSlider;
let masterVolumeValue;

// OSCILLATOR ELEMENTS
let osc1VolumeSlider;
let osc1VolumeValue;
let osc2VolumeSlider;
let osc2VolumeValue;
let osc3VolumeSlider;
let osc3VolumeValue;

// OSCILLAOTR GAINS
let oscillatorGains = {};

// METRONOME ELEMENTS
let bpmInput;
let metronomeVolumeSlider;
let metronomeVolumeValue;
let startMetronomeButton;
let stopMetronomeButton;
let metronomeStatus;
let metronomeInterval = null;

// METRONOME GAIN
let metronomeGain = null;
let isStartingMetronome = false;

// AUDIO RECORDING ELEMENTS
const DEFAULT_FORMATS = [{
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

const WAV_FORMAT = {
    value: "wav",
    label: "WAV (.wav)",
    mimeType: "audio/wav",
    extension: "wav"
};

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
let isStartingRecording = false;

// APPLICATION INITIALIZATION
function initApp() {
    console.log("Initializing application...");

    // KEYBOARD ELEMENTS
    playingNotes = document.getElementById("playing-notes");
    pianoKeys = document.querySelectorAll(".piano-key");

    // MASTER GAIN ELEMENTS
    masterVolumeSlider = document.getElementById("master-volume");
    masterVolumeValue = document.getElementById("master-volume-value");

    // OSCILLATOR GAIN ELEMENTS
    osc1VolumeSlider = document.getElementById("oscillator1-volume");
    osc1VolumeValue = document.getElementById("oscillator1-volume-value");
    osc2VolumeSlider = document.getElementById("oscillator2-volume");
    osc2VolumeValue = document.getElementById("oscillator2-volume-value");
    osc3VolumeSlider = document.getElementById("oscillator3-volume");
    osc3VolumeValue = document.getElementById("oscillator3-volume-value");

    // WAVEFORM ELEMENTS
    waveformPanels = document.querySelectorAll(".oscillator-waveform");

    // FX ELEMENTS
    fxSection = document.getElementById("fx-section");
    fxTabs = document.querySelectorAll(".fx-tab");
    fxRacks = document.querySelectorAll(".fx-rack");

    fxSettingsOverlay = document.getElementById("fx-settings-overlay");
    fxSettingsTitle = document.getElementById("fx-settings-title");
    fxSettingsContent = document.getElementById("fx-settings-content");
    closeFxSettingsButton = document.getElementById("close-fx-settings");

    // METRONOME ELEMENTS
    bpmInput = document.getElementById("bpm-input");
    metronomeVolumeSlider = document.getElementById("metronome-volume");
    metronomeVolumeValue = document.getElementById("metronome-volume-value");
    startMetronomeButton = document.getElementById("metronome-start-button");
    stopMetronomeButton = document.getElementById("metronome-stop-button");
    metronomeStatus = document.getElementById("metronome-status");

    // RECORDING ELEMENTS
    recordingFormatSelect = document.getElementById("recording-formats");
    startRecordingButton = document.getElementById("start-recording-button");
    stopRecordingButton = document.getElementById("stop-recording-button");
    recordingDownload = document.getElementById("recording-download");
    recordingStatus = document.getElementById("recording-status");

    // INITIALIZE CONTROLS VIA FUNCTIONS

    initVolumeControls();

    initWaveformSelect();
    initHarmonicControls();

    initFxUI();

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

    oscillatorGains.osc1 = masterAudioContext.createGain();
    oscillatorGains.osc2 = masterAudioContext.createGain();
    oscillatorGains.osc3 = masterAudioContext.createGain();

    oscillatorGains.osc1.gain.value = 0.8;
    oscillatorGains.osc2.gain.value = 0.0;
    oscillatorGains.osc3.gain.value = 0.0;

    masterGain = masterAudioContext.createGain();
    masterGain.gain.value = 0.5;

    masterGain.connect(masterAudioContext.destination);

    recordingDestination = masterAudioContext.createMediaStreamDestination();
    masterGain.connect(recordingDestination);

    metronomeGain = masterAudioContext.createGain();
    metronomeGain.gain.value = 0.8;
    metronomeGain.connect(masterAudioContext.destination);

    oscillatorGains.osc1.connect(masterGain);
    oscillatorGains.osc2.connect(masterGain);
    oscillatorGains.osc3.connect(masterGain);
}

// MASTER AND OSCILLATOR GAIN CONTROLS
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

    osc1VolumeSlider.addEventListener("input", (event) => {
        const volumeValue = Number(osc1VolumeSlider.value) / 100;
        if (oscillatorGains.osc1) {
            setOscillatorVolume("osc1", event.target.value / 100);
        }
        osc1VolumeValue.textContent = `${osc1VolumeSlider.value}%`
    });

    osc2VolumeSlider.addEventListener("input", (event) => {
        const volumeValue = Number(osc2VolumeSlider.value) / 100;
        if (oscillatorGains.osc2) {
            setOscillatorVolume("osc2", event.target.value / 100);
        }
        osc2VolumeValue.textContent = `${osc2VolumeSlider.value}%`
    });

    osc3VolumeSlider.addEventListener("input", (event) => {
        const volumeValue = Number(osc3VolumeSlider.value) / 100;
        if (oscillatorGains.osc3) {
            setOscillatorVolume("osc3", event.target.value / 100);
        }
        osc3VolumeValue.textContent = `${osc3VolumeSlider.value}%`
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

function initFxUI() {

}

function initWaveformSelect() {

}

function initHarmonicControls() {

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

    if (!activeKeys.has(key) || activeOscillators.has(key)) {
        return;
    }

    const note = notes[key];

    const noteOscillators = [];
    const noteOscillatorLayers = [
        oscillatorGains.osc1,
        oscillatorGains.osc2,
        oscillatorGains.osc3
    ];

    for (const layerGain of noteOscillatorLayers) {
        const osc = masterAudioContext.createOscillator();

        applyWaveform(osc)

        osc.frequency.value = note.frequency;

        const noteGain = masterAudioContext.createGain();

        osc.connect(noteGain);
        noteGain.connect(layerGain);

        const now = masterAudioContext.currentTime;

        noteGain.gain.setValueAtTime(0, now);
        noteGain.gain.linearRampToValueAtTime(0.3, now + 0.02);

        osc.start(now);

        noteOscillators.push({ osc, gain: noteGain });
    }

    activeOscillators.set(key, noteOscillators);

    updateKeyboard();
    updatePlayingNotes();
}

// STOP NOTE
function stopNote(key) {
    key = key.toLowerCase();

    const active = activeOscillators.get(key);

    if (!active) {
        return;
    }

    const now = masterAudioContext.currentTime;

    for (const { osc, gain }
        of active) {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0, now, 0.015);

        osc.stop(now + 0.08);
    }

    activeOscillators.delete(key);

    updateKeyboard();
    updatePlayingNotes();
}

// START METRONOME
async function startMetronome() {
    const bpm = Number(bpmInput.value);

    if (!Number.isInteger(bpm) || bpm < 1 || bpm > 300) {
        metronomeStatus.textContent =
            "Enter a BPM between 1 and 300.";
        return;
    }

    if (metronomeInterval !== null || isStartingMetronome) {
        return;
    }

    isStartingMetronome = true;
    startMetronomeButton.disabled = true;

    try {
        initAudio();

        if (masterAudioContext.state === "suspended") {
            await masterAudioContext.resume();
        }

        const interval = 60000 / bpm;

        playClick();

        metronomeInterval = setInterval(() => {
            playClick();
        }, interval);

        stopMetronomeButton.disabled = false;
        bpmInput.disabled = true;

        metronomeStatus.textContent = `Playing at ${bpm} BPM`;

    } catch (error) {
        metronomeStatus.textContent =
            "Unable to start the metronome.";

        console.error("Metronome startup error:", error);

        startMetronomeButton.disabled = false;
        stopMetronomeButton.disabled = true;
        bpmInput.disabled = false;

    } finally {
        isStartingMetronome = false;
    }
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

// SET GAIN VALUE FOR UNIQUE OSCILLATOR
function setOscillatorVolume(oscillator, volume) {
    if (!oscillatorGains[oscillator]) {
        return;
    }

    const now = masterAudioContext.currentTime;

    oscillatorGains[oscillator].gain.setTargetAtTime(
        volume,
        now,
        0.015
    );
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

    availableRecordingFormats = DEFAULT_FORMATS.filter(format =>
        MediaRecorder.isTypeSupported(format.mimeType)
    );

    recordingFormatSelect.innerHTML = "";

    if (availableRecordingFormats.length === 0) {
        recordingFormatSelect.innerHTML =
            '<option value="">No supported recording formats</option>';
        recordingFormatSelect.disabled = true;
        return;
    }

    availableRecordingFormats.push(WAV_FORMAT);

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
    if (isStartingRecording) { return; }

    if (mediaRecorder && mediaRecorder.state !== "inactive") { return; }

    isStartingRecording = true;

    try {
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

        activeRecordingFormat = selectedFormat;
        recordedChunks = [];

        const finalRecordingFormat = activeRecordingFormat.value === "wav" ?
            availableRecordingFormats.find(format => format.value !== "wav") :
            activeRecordingFormat;

        if (!finalRecordingFormat) {
            recordingStatus.textContent = "No supported recording format selected or there are no supported recording formats available.";
            return;
        }

        recordingFormatSelect.disabled = true;

        mediaRecorder = new MediaRecorder(
            recordingDestination.stream, { mimeType: finalRecordingFormat.mimeType }
        );

        mediaRecorder.ondataavailable = event => {
            if (event.data.size > 0) {
                recordedChunks.push(event.data);
            }
        };

        mediaRecorder.onstop = async() => {
            try {
                await saveRecording();
            } catch (error) {
                recordingStatus.textContent = "MediaRecorder error while processing recording on stop.";
                console.error("MediaRecorder error while processing or convertion on recording stop.", error);
            } finally {
                recordedChunks = [];
                startRecordingButton.disabled = false;
                stopRecordingButton.disabled = true;
                recordingFormatSelect.disabled = false;
            }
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

        recordingStatus.textContent = `Recording (${activeRecordingFormat.extension.toUpperCase()})`;
    } catch (error) {
        recordingStatus.textContent = "Unable to start recording. Check browser recording support.";
        console.error("Recording startup error:", error);

        startRecordingButton.disabled = false;
        stopRecordingButton.disabled = true;
        recordingFormatSelect.disabled = false;
    } finally {
        isStartingRecording = false;
    }
}

// STOP RECORDING
function stopRecording() {
    if (!mediaRecorder || mediaRecorder.state !== "recording") {
        return;
    }

    mediaRecorder.stop();

    stopRecordingButton.disabled = true;

    recordingStatus.textContent = "Processing recording...";
}

// SAVE RECORDING
async function saveRecording() {
    if (recordedChunks.length === 0) {
        throw new Error("saveRecording couldn't start because MediaRecorder recorded no data.");
    }

    let blob;

    if (activeRecordingFormat.value === "wav") {

        // Combine MediaRecorder chunks
        const audioBlob = new Blob(recordedChunks, {
            type: mediaRecorder.mimeType
        });

        // Convert Blob into ArrayBuffer
        const arrayBuffer = await audioBlob.arrayBuffer();

        // Decode into PCM AudioBuffer
        const audioBuffer = await masterAudioContext.decodeAudioData(arrayBuffer);

        // Convert AudioBuffer into WAV Blob
        blob = bufferToWav(audioBuffer);

    } else {

        // Save original MediaRecorder chunks
        blob = new Blob(recordedChunks, {
            type: activeRecordingFormat.mimeType
        });

    }

    if (recordingUrl) {
        URL.revokeObjectURL(recordingUrl);
    }

    recordingUrl = URL.createObjectURL(blob);

    recordingDownload.href = recordingUrl;
    recordingDownload.download = `recording.${activeRecordingFormat.extension}`;
    recordingDownload.hidden = false;

    recordingStatus.textContent = "Recording ready to download.";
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
        active.forEach(({ osc }) => {
            applyWaveform(osc);
        });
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

function bufferToWav(buffer) {
    let numOfChan = buffer.numberOfChannels;
    let length = buffer.length * numOfChan * 2 + 44;
    let buffer2 = new ArrayBuffer(length);
    let view = new DataView(buffer2);
    let channels = [];
    let pos = 0;
    let offset = 0;

    function setUint16(data) {
        view.setUint16(pos, data, true);
        pos += 2;
    }

    function setUint32(data) {
        view.setUint32(pos, data, true);
        pos += 4;
    }

    setUint32(0x46464952);
    setUint32(length - 8);
    setUint32(0x45564157);

    setUint32(0x20746d66);
    setUint32(16);
    setUint16(1);
    setUint16(numOfChan);
    setUint32(buffer.sampleRate);
    setUint32(buffer.sampleRate * 2 * numOfChan);
    setUint16(numOfChan * 2);
    setUint16(16);

    setUint32(0x61746164);
    setUint32(length - pos - 4);

    for (let i = 0; i < buffer.numberOfChannels; i++) channels.push(buffer.getChannelData(i));

    while (pos < length) {
        for (let i = 0; i < numOfChan; i++) {
            let sample = channels[i][offset];

            if (!Number.isFinite(sample)) {
                sample = 0;
            }

            sample = Math.max(-1, Math.min(1, sample));
            sample = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
            view.setInt16(pos, sample, true);
            pos += 2;
        }
        offset++;
    }

    return new Blob([buffer2], { type: "audio/wav" });
}

// COMPUTER KEYBOARD CONTROLS
function initKeyboardControls() {
    document.addEventListener("keydown", event => {
        // Ignore keyboard shortcuts involving modifier keys
        if (event.ctrlKey || event.altKey || event.metaKey) {
            return;
        }

        // Ignore keyboard input when typing in editable elements
        if (
            event.target instanceof Element &&
            (
                event.target.closest("input, textarea, select") ||
                event.target.isContentEditable
            )
        ) {
            return;
        }

        const key = event.key.toLowerCase();

        if (!notes[key]) { return; }

        event.preventDefault();

        if (event.repeat) { return; }

        activeKeys.add(key);

        playNote(key);
    });

    document.addEventListener("keyup", event => {
        stopNote(event.key);
    });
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

// UPDATE PLAYING NOTES KEYBOARD DISPLAY PANEL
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
        indicator.textContent = `${key.toUpperCase()} : ${notes[key].name}`;
        playingNotes.appendChild(indicator);
    });
}

// MOUSE / TOUCH CONTROLS
function initPointerControls() {
    pianoKeys.forEach(button => {
        const key = button.dataset.key;

        button.addEventListener("pointerdown", event => {
            event.preventDefault();

            button.setPointerCapture(event.pointerId);

            activeKeys.add(key);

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

    window.addEventListener("pagehide", () => {
        if (recordingUrl) {
            URL.revokeObjectURL(recordingUrl);
            recordingUrl = null;
        }
    });
}

// Wait for full DOM content load from above before calling initApp() from ./public/scripts/app.js
document.addEventListener("DOMContentLoaded", initApp);