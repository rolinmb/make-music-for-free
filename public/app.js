"use strict";

const audioContext = new AudioContext();

// Master volume node
const masterGain = audioContext.createGain();
masterGain.gain.value = 0.5;
masterGain.connect(audioContext.destination);

// MUSICAL NOTES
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


// Currently playing oscillators
const activeOscillators = new Map();

// UI ELEMENTS
const volumeSlider = document.getElementById("master-volume");
const volumeValue = document.getElementById("volume-value");
const playingNotes = document.getElementById("playing-notes");

const pianoKeys = document.querySelectorAll(".piano-key");

// MASTER VOLUME
volumeSlider.addEventListener("input", () => {
    const volume = Number(volumeSlider.value) / 100;
    masterGain.gain.setTargetAtTime(
        volume,
        audioContext.currentTime,
        0.015
    );
    volumeValue.textContent = `${volumeSlider.value}%`;
});


// START NOTE
async function playNote(key) {
    key = key.toLowerCase();
    // Ignore invalid keys and already-playing notes
    if (!notes[key] || activeOscillators.has(key)) {
        return;
    }
    // Resume audio after browser user interaction
    if (audioContext.state === "suspended") {
        await audioContext.resume();
    }
    const note = notes[key];
    // Create oscillator
    const oscillator = audioContext.createOscillator();
    // Create individual note volume
    const gain = audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = note.frequency;
    // Connect audio nodes
    oscillator.connect(gain);
    gain.connect(masterGain);
    // Smooth attack envelope
    const now = audioContext.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(
        0.3,
        now + 0.02
    );
    oscillator.start(now);
    // Store active oscillator
    activeOscillators.set(key, {
        oscillator,
        gain,
        note
    });
    // Update visual interface
    updateKeyboard();
    updatePlayingNotes();
}

// STOP NOTE
function stopNote(key) {
    key = key.toLowerCase();
    const active = activeOscillators.get(key);
    if (!active) return;
    const now = audioContext.currentTime;
    // Smooth release envelope
    active.gain.gain.cancelScheduledValues(now);
    active.gain.gain.setTargetAtTime(
        0,
        now,
        0.015
    );
    // Stop oscillator after release
    active.oscillator.stop(now + 0.08);
    // Remove from active notes
    activeOscillators.delete(key);
    // Update visual interface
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

// COMPUTER KEYBOARD EVENTS
document.addEventListener("keydown", event => {
    const key = event.key.toLowerCase();
    if (!notes[key]) return;
    event.preventDefault();
    if (event.repeat) return;
    playNote(key);
});

document.addEventListener("keyup", event => {
    const key = event.key.toLowerCase();
    stopNote(key);
});


// MOUSE / TOUCH EVENTS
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

});

// WINDOW FOCUS EVENTS
window.addEventListener("blur", () => {
    for (const key of activeOscillators.keys()) {
        stopNote(key);
    }
});

document.addEventListener("DOMContentLoaded", () => {
    console.log("DOM Content has loaded");
});