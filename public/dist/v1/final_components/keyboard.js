import { NOTE_IDS, NOTES, NUM_OSCILLATORS } from "../final_config/constants.js";
import { ensureAudioReady } from "../final_engine/audio_ctx.js";
import { wasmCall } from "../final_engine/wasm_bridge.js";
import { getOscillatorWaveformId } from "./oscillators.js";

const activeNotes = new Set();
const activeKeys = new Set();

let playingNotes = null;
let pianoKeys = null;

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
    indicator.textContent = `${key.toUpperCase()} : ${NOTES[key].name}`;
    playingNotes.appendChild(indicator);
  });
}

async function playNote(key) {
  key = String(key).toLowerCase();

  if (!NOTES[key] || activeNotes.has(key)) {
    return;
  }

  try {
    await ensureAudioReady();

    // A key may have been released while audio initialization was pending.
    if (!activeKeys.has(key) || activeNotes.has(key)) {
      return;
    }

    const note = NOTES[key];
    const noteId = NOTE_IDS[key];

    for (let index = 0; index < NUM_OSCILLATORS; index++) {
      const waveId = getOscillatorWaveformId(index);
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

export function releaseAllNotes() {
  for (let index = 0; index < NUM_OSCILLATORS; index++) {
    wasmCall("all_notes_off", index);
  }

  activeNotes.clear();
  activeKeys.clear();
  updateKeyboard();
  updatePlayingNotes();
}

function initKeyboardEvents() {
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

    if (!NOTES[key]) return;

    event.preventDefault();

    if (event.repeat || activeKeys.has(key)) {
      return;
    }

    activeKeys.add(key);
    playNote(key);
  });

  document.addEventListener("keyup", (event) => {
    const key = event.key.toLowerCase();
    if (NOTES[key]) {
      stopNote(key);
    }
  });
}

function initPointerControls() {
  if (!pianoKeys) return;

  pianoKeys.forEach((button) => {
    const key = button.dataset.key;

    if (!NOTES[key]) return;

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

export function initKeyboard() {
  playingNotes = document.getElementById("playing-notes");
  pianoKeys = document.querySelectorAll(".piano-key");

  initKeyboardEvents();
  initPointerControls();

  updateKeyboard();
  updatePlayingNotes();
}
