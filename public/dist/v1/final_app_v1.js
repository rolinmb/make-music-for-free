import { preloadWasmBytes } from "./final_engine/wasm_bridge.js";
import { registerEngineHooks } from "./final_engine/audio_ctx.js";
import {
  getInitialGains,
  initVolumeControls,
  syncVolumesToWasm,
} from "./final_components/mixer.js";
import {
  initWaveformControls,
  syncOscillatorsToWasm,
} from "./final_components/oscillators.js";
import { initFxUI, syncAllFxChainsToWasm } from "./final_components/fx_rack.js";
import { initMetronome } from "./final_components/metronome.js";
import {
  cleanupRecordingUrl,
  initRecording,
} from "./final_components/recorder.js";
import { initKeyboard, releaseAllNotes } from "./final_components/keyboard.js";

function syncAllWasmState() {
  syncVolumesToWasm();
  syncOscillatorsToWasm();
  syncAllFxChainsToWasm();
}

function initApp() {
  // Begin fetching driver.wasm early so it is ready on first note/interaction.
  preloadWasmBytes().catch((error) => {
    console.error("Failed to preload driver.wasm:", error);
  });

  registerEngineHooks({
    getInitialGains,
    onReadySync: syncAllWasmState,
  });

  initVolumeControls();
  initWaveformControls();
  initFxUI();
  initMetronome();
  initRecording();
  initKeyboard();

  window.addEventListener("blur", releaseAllNotes);
  window.addEventListener("pagehide", cleanupRecordingUrl);

  console.log("Application initialized.");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp, { once: true });
} else {
  initApp();
}
