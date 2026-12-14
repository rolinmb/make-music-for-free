import { initWasmEngine } from "./wasm_bridge.js";

let masterAudioContext = null;
let masterGain = null;
let metronomeGain = null;
let recordingDestination = null;

let initialGainProvider = null;
let syncStateCallback = null;

export function registerEngineHooks({ getInitialGains, onReadySync }) {
  initialGainProvider = getInitialGains;
  syncStateCallback = onReadySync;
}

export function getAudioNodes() {
  return {
    masterAudioContext,
    masterGain,
    metronomeGain,
    recordingDestination,
  };
}

export async function ensureAudioReady() {
  if (!masterAudioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) {
      throw new Error("This browser does not support the Web Audio API.");
    }

    const gains = initialGainProvider
      ? initialGainProvider()
      : { master: 0.5, metronome: 0.8 };

    masterAudioContext = new AudioContextClass();

    masterGain = masterAudioContext.createGain();
    masterGain.gain.value = gains.master;
    masterGain.connect(masterAudioContext.destination);

    // Recording receives the master mix.
    recordingDestination = masterAudioContext.createMediaStreamDestination();
    masterGain.connect(recordingDestination);

    // Metronome is connected directly to speakers, not recording.
    metronomeGain = masterAudioContext.createGain();
    metronomeGain.gain.value = gains.metronome;
    metronomeGain.connect(masterAudioContext.destination);
  }

  await initWasmEngine(masterAudioContext, masterGain, syncStateCallback);

  if (masterAudioContext.state === "suspended") {
    await masterAudioContext.resume();
  }

  return getAudioNodes();
}
