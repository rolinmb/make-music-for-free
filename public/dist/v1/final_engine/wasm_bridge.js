import { WASM_URL } from "../final_config/constants.js";

let wasmBytesPromise = null;
let wasmAudioNode = null;
let wasmWorkletPort = null;
let wasmDirectInstance = null;
let wasmDirectOutPtr = 0;
let wasmReady = false;
let wasmInitPromise = null;
const pendingWasmCalls = [];

export function preloadWasmBytes() {
  if (!wasmBytesPromise) {
    wasmBytesPromise = fetch(WASM_URL).then((response) => {
      if (!response.ok) {
        throw new Error(`Unable to load ${WASM_URL} (${response.status})`);
      }
      return response.arrayBuffer();
    });
  }
  return wasmBytesPromise;
}

export function wasmCall(fn, ...args) {
  if (!wasmReady) {
    pendingWasmCalls.push({ fn, args });
    return;
  }

  if (wasmWorkletPort) {
    wasmWorkletPort.postMessage({ type: "call", fn, args });
  } else if (
    wasmDirectInstance &&
    typeof wasmDirectInstance.exports[fn] === "function"
  ) {
    wasmDirectInstance.exports[fn](...args);
  }
}

function flushPendingWasmCalls() {
  while (pendingWasmCalls.length > 0) {
    const { fn, args } = pendingWasmCalls.shift();
    wasmCall(fn, ...args);
  }
}

function buildWorkletProcessorSource() {
  return `
class WasmSynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.exports = null;
    this.outPtr = 0;
    this.capacity = 0;
    this.port.onmessage = async (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === "init") {
        try {
          const { instance } = await WebAssembly.instantiate(msg.wasmBytes);
          this.exports = instance.exports;
          this.exports.audio_init(msg.sampleRate);
          this.outPtr = this.exports.get_output_buffer();
          this.capacity = this.exports.get_output_capacity();
          this.port.postMessage({ type: "ready" });
        } catch (err) {
          this.port.postMessage({ type: "error", message: String(err) });
        }
      } else if (msg.type === "call" && this.exports) {
        const fn = this.exports[msg.fn];
        if (typeof fn === "function") {
          fn(...msg.args);
        }
      }
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const left = output[0];
    const right = output[1] || output[0];
    const frames = left.length;

    if (!this.exports) {
      left.fill(0);
      if (right !== left) right.fill(0);
      return true;
    }

    let offset = 0;
    while (offset < frames) {
      const chunk = Math.min(frames - offset, this.capacity || 2048);
      const written = this.exports.process_audio(chunk, this.outPtr);
      const buf = new Float32Array(
        this.exports.memory.buffer,
        this.outPtr,
        written * 2,
      );
      for (let i = 0; i < written; i++) {
        left[offset + i] = buf[i * 2];
        if (right !== left) {
          right[offset + i] = buf[i * 2 + 1];
        }
      }
      offset += written || chunk;
    }
    return true;
  }
}
registerProcessor("wasm-synth-processor", WasmSynthProcessor);
`;
}

export async function initWasmEngine(
  audioContext,
  destinationNode,
  onReadySync,
) {
  if (wasmInitPromise) return wasmInitPromise;

  wasmInitPromise = (async () => {
    const wasmBytes = await preloadWasmBytes();

    if (audioContext.audioWorklet && typeof AudioWorkletNode !== "undefined") {
      try {
        const blob = new Blob([buildWorkletProcessorSource()], {
          type: "application/javascript",
        });
        const workletUrl = URL.createObjectURL(blob);

        try {
          await audioContext.audioWorklet.addModule(workletUrl);
        } finally {
          URL.revokeObjectURL(workletUrl);
        }

        const node = new AudioWorkletNode(
          audioContext,
          "wasm-synth-processor",
          {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          },
        );

        await new Promise((resolve, reject) => {
          node.port.onmessage = (event) => {
            if (event.data?.type === "ready") {
              resolve();
            } else if (event.data?.type === "error") {
              reject(new Error(event.data.message));
            }
          };
          const copy = wasmBytes.slice(0);
          node.port.postMessage(
            {
              type: "init",
              wasmBytes: copy,
              sampleRate: audioContext.sampleRate,
            },
            [copy],
          );
        });

        wasmAudioNode = node;
        wasmWorkletPort = node.port;
        wasmAudioNode.connect(destinationNode);
        wasmReady = true;
        if (onReadySync) onReadySync();
        flushPendingWasmCalls();
        return;
      } catch (workletError) {
        console.warn(
          "AudioWorklet unavailable, falling back to ScriptProcessorNode:",
          workletError,
        );
      }
    }

    // Fallback: ScriptProcessorNode on main thread
    const { instance } = await WebAssembly.instantiate(wasmBytes.slice(0));
    wasmDirectInstance = instance;
    wasmDirectInstance.exports.audio_init(audioContext.sampleRate);
    wasmDirectOutPtr = wasmDirectInstance.exports.get_output_buffer();

    const bufferSize = 1024;
    const scriptNode = audioContext.createScriptProcessor(bufferSize, 0, 2);

    scriptNode.onaudioprocess = (event) => {
      const left = event.outputBuffer.getChannelData(0);
      const right = event.outputBuffer.getChannelData(1);
      const exports = wasmDirectInstance.exports;
      const frames = left.length;
      const capacity = exports.get_output_capacity();

      let offset = 0;
      while (offset < frames) {
        const chunk = Math.min(frames - offset, capacity);
        const written = exports.process_audio(chunk, wasmDirectOutPtr);
        const buf = new Float32Array(
          exports.memory.buffer,
          wasmDirectOutPtr,
          written * 2,
        );
        for (let i = 0; i < written; i++) {
          left[offset + i] = buf[i * 2];
          right[offset + i] = buf[i * 2 + 1];
        }
        offset += written || chunk;
      }
    };

    wasmAudioNode = scriptNode;
    wasmAudioNode.connect(destinationNode);
    wasmReady = true;
    if (onReadySync) onReadySync();
    flushPendingWasmCalls();
  })();

  return wasmInitPromise;
}
