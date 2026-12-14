import { ensureAudioReady, getAudioNodes } from "../final_engine/audio_ctx.js";

let bpmInput = null;
let startMetronomeButton = null;
let stopMetronomeButton = null;
let metronomeStatus = null;

let metronomeInterval = null;
let isStartingMetronome = false;

function playClick() {
  const { masterAudioContext, metronomeGain } = getAudioNodes();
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
    await ensureAudioReady();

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

export function stopMetronome() {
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

export function initMetronome() {
  bpmInput = document.getElementById("bpm-input");
  startMetronomeButton = document.getElementById("metronome-start-button");
  stopMetronomeButton = document.getElementById("metronome-stop-button");
  metronomeStatus = document.getElementById("metronome-status");

  if (startMetronomeButton) {
    startMetronomeButton.addEventListener("click", startMetronome);
  }

  if (stopMetronomeButton) {
    stopMetronomeButton.addEventListener("click", stopMetronome);
    stopMetronomeButton.disabled = true;
  }
}
