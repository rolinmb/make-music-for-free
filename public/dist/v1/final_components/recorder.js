import { ensureAudioReady, getAudioNodes } from "../final_engine/audio_ctx.js";

const DEFAULT_FORMATS = [
  {
    value: "ogg",
    label: "Ogg (.ogg)",
    mimeType: "audio/ogg;codecs=opus",
    extension: "ogg",
  },
  {
    value: "m4a",
    label: "M4A (.m4a)",
    mimeType: "audio/mp4;codecs=mp4a.40.2",
    extension: "m4a",
  },
];

const WAV_FORMAT = {
  value: "wav",
  label: "WAV (.wav)",
  mimeType: "audio/wav",
  extension: "wav",
};

let recordingFormatSelect = null;
let startRecordingButton = null;
let stopRecordingButton = null;
let recordingDownload = null;
let recordingStatus = null;

let availableRecordingFormats = [];
let activeRecordingFormat = null;

let mediaRecorder = null;
let recordedChunks = [];
let recordingUrl = null;

let isStartingRecording = false;

function bufferToWav(buffer) {
  const channels = buffer.numberOfChannels;
  const bytesPerSample = 2;

  const dataLength = buffer.length * channels * bytesPerSample;

  const output = new ArrayBuffer(44 + dataLength);
  const view = new DataView(output);

  let offset = 0;

  const writeString = (value) => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset++, value.charCodeAt(i));
    }
  };

  const writeUint16 = (value) => {
    view.setUint16(offset, value, true);
    offset += 2;
  };

  const writeUint32 = (value) => {
    view.setUint32(offset, value, true);
    offset += 4;
  };

  writeString("RIFF");
  writeUint32(36 + dataLength);
  writeString("WAVE");

  writeString("fmt ");
  writeUint32(16);
  writeUint16(1);
  writeUint16(channels);
  writeUint32(buffer.sampleRate);

  writeUint32(buffer.sampleRate * channels * bytesPerSample);

  writeUint16(channels * bytesPerSample);
  writeUint16(16);

  writeString("data");
  writeUint32(dataLength);

  const channelData = Array.from({ length: channels }, (_, index) =>
    buffer.getChannelData(index),
  );

  for (let frame = 0; frame < buffer.length; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      let sample = channelData[channel][frame];

      if (!Number.isFinite(sample)) {
        sample = 0;
      }

      sample = Math.max(-1, Math.min(1, sample));

      view.setInt16(
        offset,
        sample < 0 ? sample * 0x8000 : sample * 0x7fff,
        true,
      );

      offset += 2;
    }
  }

  return new Blob([output], { type: "audio/wav" });
}

function initRecordingFormats() {
  if (!recordingFormatSelect) return;

  availableRecordingFormats = [];

  if (typeof MediaRecorder === "undefined") {
    recordingFormatSelect.innerHTML =
      '<option value="">Recording is not supported</option>';
    recordingFormatSelect.disabled = true;
    return;
  }

  availableRecordingFormats = DEFAULT_FORMATS.filter((format) =>
    MediaRecorder.isTypeSupported(format.mimeType),
  );

  recordingFormatSelect.innerHTML = "";

  if (availableRecordingFormats.length === 0) {
    recordingFormatSelect.innerHTML =
      '<option value="">No supported Ogg or M4A recording format</option>';
    recordingFormatSelect.disabled = true;
    return;
  }

  availableRecordingFormats.push(WAV_FORMAT);

  availableRecordingFormats.forEach((format) => {
    const option = document.createElement("option");
    option.value = format.value;
    option.textContent = format.label;
    recordingFormatSelect.appendChild(option);
  });

  recordingFormatSelect.disabled = false;
}

async function saveRecording() {
  if (recordedChunks.length === 0) {
    throw new Error("The recorder produced no audio data.");
  }

  const { masterAudioContext } = getAudioNodes();
  let blob;

  if (activeRecordingFormat.value === "wav") {
    const recordedBlob = new Blob(recordedChunks, {
      type: mediaRecorder.mimeType,
    });
    const arrayBuffer = await recordedBlob.arrayBuffer();
    const audioBuffer = await masterAudioContext.decodeAudioData(arrayBuffer);
    blob = bufferToWav(audioBuffer);
  } else {
    blob = new Blob(recordedChunks, {
      type: activeRecordingFormat.mimeType,
    });
  }

  cleanupRecordingUrl();
  recordingUrl = URL.createObjectURL(blob);

  if (recordingDownload) {
    recordingDownload.href = recordingUrl;
    recordingDownload.download = `recording.${activeRecordingFormat.extension}`;
    recordingDownload.hidden = false;
  }

  if (recordingStatus) {
    recordingStatus.textContent = "Recording ready to download.";
  }
}

async function startRecording() {
  if (
    isStartingRecording ||
    (mediaRecorder && mediaRecorder.state !== "inactive")
  ) {
    return;
  }

  isStartingRecording = true;

  try {
    const { recordingDestination } = await ensureAudioReady();

    const selectedFormat = availableRecordingFormats.find(
      (format) => format.value === recordingFormatSelect?.value,
    );

    if (!selectedFormat) {
      throw new Error("No supported recording format is selected.");
    }

    const nativeFormat =
      selectedFormat.value === "wav"
        ? availableRecordingFormats.find((format) => format.value !== "wav")
        : selectedFormat;

    if (!nativeFormat) {
      throw new Error(
        "A supported native format is required to create WAV output.",
      );
    }

    activeRecordingFormat = selectedFormat;
    recordedChunks = [];
    cleanupRecordingUrl();

    mediaRecorder = new MediaRecorder(recordingDestination.stream, {
      mimeType: nativeFormat.mimeType,
    });

    mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        recordedChunks.push(event.data);
      }
    };

    mediaRecorder.onerror = (event) => {
      console.error("MediaRecorder error:", event.error || event);

      if (recordingStatus) {
        recordingStatus.textContent = "Recording error.";
      }
      if (startRecordingButton) {
        startRecordingButton.disabled = false;
      }
      if (stopRecordingButton) {
        stopRecordingButton.disabled = true;
      }
      if (recordingFormatSelect) {
        recordingFormatSelect.disabled = false;
      }
    };

    mediaRecorder.onstop = async () => {
      try {
        await saveRecording();
      } catch (error) {
        console.error("Unable to process recording:", error);
        if (recordingStatus) {
          recordingStatus.textContent = "Unable to process the recording.";
        }
      } finally {
        recordedChunks = [];
        if (startRecordingButton) {
          startRecordingButton.disabled = false;
        }
        if (stopRecordingButton) {
          stopRecordingButton.disabled = true;
        }
        if (recordingFormatSelect) {
          recordingFormatSelect.disabled = false;
        }
      }
    };

    mediaRecorder.start();

    if (startRecordingButton) {
      startRecordingButton.disabled = true;
    }
    if (stopRecordingButton) {
      stopRecordingButton.disabled = false;
    }
    if (recordingFormatSelect) {
      recordingFormatSelect.disabled = true;
    }
    if (recordingDownload) {
      recordingDownload.hidden = true;
    }
    if (recordingStatus) {
      recordingStatus.textContent = `Recording (${activeRecordingFormat.extension.toUpperCase()})`;
    }
  } catch (error) {
    console.error("Recording startup error:", error);

    if (recordingStatus) {
      recordingStatus.textContent =
        error.message || "Unable to start recording.";
    }
    if (startRecordingButton) {
      startRecordingButton.disabled = false;
    }
    if (stopRecordingButton) {
      stopRecordingButton.disabled = true;
    }
    if (recordingFormatSelect) {
      recordingFormatSelect.disabled = false;
    }
  } finally {
    isStartingRecording = false;
  }
}

function stopRecording() {
  if (!mediaRecorder || mediaRecorder.state !== "recording") {
    return;
  }

  mediaRecorder.stop();

  if (stopRecordingButton) {
    stopRecordingButton.disabled = true;
  }

  if (recordingStatus) {
    recordingStatus.textContent = "Processing recording...";
  }
}

export function cleanupRecordingUrl() {
  if (recordingUrl) {
    URL.revokeObjectURL(recordingUrl);
    recordingUrl = null;
  }
}

export function initRecording() {
  recordingFormatSelect = document.getElementById("recording-formats");
  startRecordingButton = document.getElementById("start-recording-button");
  stopRecordingButton = document.getElementById("stop-recording-button");
  recordingDownload = document.getElementById("recording-download");
  recordingStatus = document.getElementById("recording-status");

  initRecordingFormats();

  if (startRecordingButton) {
    startRecordingButton.addEventListener("click", startRecording);
  }

  if (stopRecordingButton) {
    stopRecordingButton.addEventListener("click", stopRecording);
    stopRecordingButton.disabled = true;
  }
}
