import { NUM_OSCILLATORS } from "../final_config/constants.js";
import { getAudioNodes } from "../final_engine/audio_ctx.js";
import { wasmCall } from "../final_engine/wasm_bridge.js";

let masterVolumeSlider = null;
let masterVolumeValue = null;

let oscillatorVolumeSliders = [];
let oscillatorVolumeValues = [];

let metronomeVolumeSlider = null;
let metronomeVolumeValue = null;

export function getSliderGain(slider, fallback) {
  if (!slider) return fallback;
  const value = Number(slider.value);
  return Number.isFinite(value) ? Math.max(0, value) / 100 : fallback;
}

export function getInitialGains() {
  return {
    master: getSliderGain(masterVolumeSlider, 0.5),
    metronome: getSliderGain(metronomeVolumeSlider, 0.8),
  };
}

export function setOscillatorVolume(oscillatorIndex, volume) {
  const clamped = Math.max(0, Math.min(1, volume));
  wasmCall("set_channel_volume", oscillatorIndex, clamped);
}

export function syncVolumesToWasm() {
  for (let i = 0; i < NUM_OSCILLATORS; i++) {
    const defaultVol = i === 0 ? 0.8 : 0;
    const vol = getSliderGain(oscillatorVolumeSliders[i], defaultVol);
    wasmCall("set_channel_volume", i, vol);
  }
}

export function initVolumeControls() {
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

  metronomeVolumeSlider = document.getElementById("metronome-volume");
  metronomeVolumeValue = document.getElementById("metronome-volume-value");

  if (masterVolumeSlider) {
    if (masterVolumeValue) {
      masterVolumeValue.textContent = `${masterVolumeSlider.value}%`;
    }

    masterVolumeSlider.addEventListener("input", () => {
      const value = Number(masterVolumeSlider.value) / 100;
      const { masterGain, masterAudioContext } = getAudioNodes();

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
      setOscillatorVolume(index, value);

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
      const { metronomeGain, masterAudioContext } = getAudioNodes();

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
