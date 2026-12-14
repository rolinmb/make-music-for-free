import {
  EFFECT_DEFINITIONS,
  EFFECT_TYPE_IDS,
  MAX_FX_SLOTS,
  NUM_OSCILLATORS,
} from "../final_config/constants.js";
import { ensureAudioReady } from "../final_engine/audio_ctx.js";
import { wasmCall } from "../final_engine/wasm_bridge.js";

// Each index maps to oscillator channel 0 / 1 / 2 in driver.wasm.
const fxChains = Array.from({ length: NUM_OSCILLATORS }, () => []);

let fxSection = null;
let fxTabs = [];
let fxRacks = [];

let fxSettingsOverlay = null;
let fxSettingsTitle = null;
let fxSettingsContent = null;
let closeFxSettingsButton = null;

let fxAddSelect = null;
let fxAddButton = null;

let activeFxOscillator = 0;
let activeFxSettings = null;

function createEffect(type) {
  if (!EFFECT_DEFINITIONS[type]) {
    throw new Error(`Unknown effect type: ${type}`);
  }

  return {
    id: `fx-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    type,
    name: EFFECT_DEFINITIONS[type].name,
    enabled: true,
    parameterValues: Object.fromEntries(
      EFFECT_DEFINITIONS[type].parameters.map((parameter) => [
        parameter.key,
        parameter.value,
      ]),
    ),
  };
}

function getEffectWasmParams(effect) {
  const v = effect.parameterValues;
  if (effect.type === "filter") {
    return [v.frequency ?? 5000, v.Q ?? 0.7, 0];
  }
  if (effect.type === "delay") {
    return [v.delayTime ?? 0.25, v.feedback ?? 0.3, v.mix ?? 0.35];
  }
  if (effect.type === "distortion") {
    return [v.amount ?? 180, v.mix ?? 0.7, 0];
  }
  if (effect.type === "reverb") {
    return [v.decay ?? 2, v.mix ?? 0.25, 0];
  }
  return [0, 0, 0];
}

function pushEffectSlotToWasm(oscillatorIndex, slot, effect) {
  const typeId = EFFECT_TYPE_IDS[effect.type] ?? 0;
  const [p1, p2, p3] = getEffectWasmParams(effect);
  wasmCall(
    "set_effect",
    oscillatorIndex,
    slot,
    typeId,
    effect.enabled ? 1 : 0,
    p1,
    p2,
    p3,
  );
}

export function syncFxChainToWasm(oscillatorIndex) {
  wasmCall("clear_effects", oscillatorIndex);
  const chain = fxChains[oscillatorIndex];
  for (let slot = 0; slot < Math.min(chain.length, MAX_FX_SLOTS); slot++) {
    pushEffectSlotToWasm(oscillatorIndex, slot, chain[slot]);
  }
}

export function syncAllFxChainsToWasm() {
  for (let i = 0; i < NUM_OSCILLATORS; i++) {
    syncFxChainToWasm(i);
  }
}

function setEffectParameter(oscillatorIndex, effect, key, value) {
  effect.parameterValues[key] = Number(value);
  const slot = fxChains[oscillatorIndex].indexOf(effect);
  if (slot !== -1 && slot < MAX_FX_SLOTS) {
    pushEffectSlotToWasm(oscillatorIndex, slot, effect);
  }
}

function selectFxOscillator(index) {
  activeFxOscillator = index;

  fxTabs.forEach((tab, tabIndex) => {
    tab.classList.toggle("active", tabIndex === index);
  });

  fxRacks.forEach((rack, rackIndex) => {
    rack.hidden = rackIndex !== index;
  });
}

function reportFxStatus(message) {
  const statusEl =
    document.getElementById("fx-status") ||
    document.getElementById("recording-status");
  if (statusEl) {
    statusEl.textContent = message;
  }
}

async function addSelectedEffect() {
  if (!fxAddSelect) return;

  if (fxChains[activeFxOscillator].length >= MAX_FX_SLOTS) {
    reportFxStatus(`Maximum of ${MAX_FX_SLOTS} effects per oscillator.`);
    return;
  }

  try {
    await ensureAudioReady();

    const effect = createEffect(fxAddSelect.value);
    fxChains[activeFxOscillator].push(effect);

    syncFxChainToWasm(activeFxOscillator);
    renderFxRacks();
  } catch (error) {
    console.error("Unable to add effect:", error);
    reportFxStatus("Unable to add effect. Check browser audio support.");
  }
}

function makeFxButton(label, callback) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", callback);
  return button;
}

function moveEffect(oscillatorIndex, effectIndex, direction) {
  const chain = fxChains[oscillatorIndex];
  const newIndex = effectIndex + direction;

  if (newIndex < 0 || newIndex >= chain.length) {
    return;
  }

  [chain[effectIndex], chain[newIndex]] = [chain[newIndex], chain[effectIndex]];

  syncFxChainToWasm(oscillatorIndex);
  renderFxRacks();
}

function removeEffect(oscillatorIndex, effectIndex) {
  const [effect] = fxChains[oscillatorIndex].splice(effectIndex, 1);

  syncFxChainToWasm(oscillatorIndex);

  if (activeFxSettings === effect) {
    closeFxSettings();
  }

  renderFxRacks();
}

function openFxSettings(oscillatorIndex, effect) {
  activeFxSettings = effect;

  selectFxOscillator(oscillatorIndex);

  fxSettingsTitle.textContent = `${effect.name} Settings`;
  fxSettingsContent.innerHTML = "";

  EFFECT_DEFINITIONS[effect.type].parameters.forEach((definition) => {
    const wrapper = document.createElement("label");
    wrapper.className = "fx-parameter";

    const heading = document.createElement("span");
    heading.textContent = `${definition.label}: `;

    const valueDisplay = document.createElement("span");

    const input = document.createElement("input");
    input.type = "range";
    input.min = String(definition.min);
    input.max = String(definition.max);
    input.step = String(definition.step);

    const currentValue =
      effect.parameterValues[definition.key] ?? definition.value;

    input.value = String(currentValue);
    valueDisplay.textContent = `${currentValue}${definition.unit || ""}`;

    input.addEventListener("input", () => {
      const value = Number(input.value);
      valueDisplay.textContent = `${value}${definition.unit || ""}`;
      setEffectParameter(oscillatorIndex, effect, definition.key, value);
    });

    wrapper.append(heading, valueDisplay, input);
    fxSettingsContent.appendChild(wrapper);
  });

  fxSettingsOverlay.hidden = false;
}

function closeFxSettings() {
  if (fxSettingsOverlay) {
    fxSettingsOverlay.hidden = true;
  }
  activeFxSettings = null;
}

function renderFxRacks() {
  fxRacks.forEach((rack, oscillatorIndex) => {
    const list = rack.querySelector(".fx-list");
    if (!list) return;

    list.innerHTML = "";

    const chain = fxChains[oscillatorIndex];

    if (chain.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-message";
      empty.textContent = "No effects added";
      list.appendChild(empty);
      return;
    }

    chain.forEach((effect, effectIndex) => {
      const item = document.createElement("div");
      item.className = "fx-item";
      item.dataset.effectId = effect.id;

      const title = document.createElement("strong");
      title.className = "fx-item-name";
      title.textContent = effect.name;

      const actions = document.createElement("div");
      actions.className = "fx-item-actions";

      const settingsButton = makeFxButton("Settings", () =>
        openFxSettings(oscillatorIndex, effect),
      );

      const bypassButton = makeFxButton(
        effect.enabled ? "Bypass" : "Enable",
        () => {
          effect.enabled = !effect.enabled;
          pushEffectSlotToWasm(oscillatorIndex, effectIndex, effect);
          renderFxRacks();
        },
      );

      const upButton = makeFxButton("↑", () =>
        moveEffect(oscillatorIndex, effectIndex, -1),
      );

      const downButton = makeFxButton("↓", () =>
        moveEffect(oscillatorIndex, effectIndex, 1),
      );

      const removeButton = makeFxButton("Remove", () =>
        removeEffect(oscillatorIndex, effectIndex),
      );

      upButton.disabled = effectIndex === 0;
      downButton.disabled = effectIndex === chain.length - 1;

      item.classList.toggle("bypassed", !effect.enabled);

      actions.append(
        settingsButton,
        bypassButton,
        upButton,
        downButton,
        removeButton,
      );

      item.append(title, actions);
      list.appendChild(item);
    });
  });
}

export function initFxUI() {
  fxSection = document.getElementById("fx-section");
  if (!fxSection) return;

  let tabsContainer = fxSection.querySelector(".fx-oscillator-tabs");
  if (!tabsContainer) {
    tabsContainer = document.createElement("div");
    tabsContainer.className = "fx-oscillator-tabs";
    fxSection.appendChild(tabsContainer);
  }

  let racksContainer = fxSection.querySelector(".fx-racks");
  if (!racksContainer) {
    racksContainer = document.createElement("div");
    racksContainer.className = "fx-racks";
    fxSection.appendChild(racksContainer);
  }

  tabsContainer.innerHTML = "";
  racksContainer.innerHTML = "";

  fxTabs = [];
  fxRacks = [];

  for (let i = 0; i < NUM_OSCILLATORS; i++) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = `fx-tab${i === 0 ? " active" : ""}`;
    tab.textContent = `Oscillator ${i + 1}`;
    tab.dataset.oscillator = String(i);

    tab.addEventListener("click", () => {
      selectFxOscillator(i);
    });

    tabsContainer.appendChild(tab);
    fxTabs.push(tab);

    const rack = document.createElement("div");
    rack.className = "fx-rack";
    rack.dataset.oscillator = String(i);

    if (i !== 0) {
      rack.hidden = true;
    }

    const heading = document.createElement("h3");
    heading.textContent = `Oscillator ${i + 1} Effects`;

    const list = document.createElement("div");
    list.className = "fx-list";

    rack.append(heading, list);
    racksContainer.appendChild(rack);
    fxRacks.push(rack);
  }

  let addRow = fxSection.querySelector(".fx-add-row");
  if (!addRow) {
    addRow = document.createElement("div");
    addRow.className = "fx-add-row";
    fxSection.appendChild(addRow);
  }

  addRow.innerHTML = "";

  fxAddSelect = document.createElement("select");
  fxAddSelect.setAttribute("aria-label", "Effect type");

  Object.entries(EFFECT_DEFINITIONS).forEach(([type, definition]) => {
    const option = document.createElement("option");
    option.value = type;
    option.textContent = definition.name;
    fxAddSelect.appendChild(option);
  });

  fxAddButton = document.createElement("button");
  fxAddButton.type = "button";
  fxAddButton.className = "fx-add-button";
  fxAddButton.textContent = "Add effect";
  fxAddButton.addEventListener("click", addSelectedEffect);

  addRow.append(fxAddSelect, fxAddButton);

  fxSettingsOverlay = fxSection.querySelector(
    "#fx-settings-overlay, .fx-settings-overlay",
  );

  if (!fxSettingsOverlay) {
    fxSettingsOverlay = document.createElement("div");
    fxSettingsOverlay.id = "fx-settings-overlay";
    fxSettingsOverlay.className = "fx-settings-overlay";
    fxSection.appendChild(fxSettingsOverlay);
  }

  fxSettingsOverlay.hidden = true;
  fxSettingsOverlay.innerHTML = "";

  const panel = document.createElement("div");
  panel.className = "fx-settings-panel";

  const header = document.createElement("div");
  header.className = "fx-settings-header";

  fxSettingsTitle = document.createElement("h3");
  fxSettingsTitle.id = "fx-settings-title";
  fxSettingsTitle.textContent = "Effect Settings";

  closeFxSettingsButton = document.createElement("button");
  closeFxSettingsButton.type = "button";
  closeFxSettingsButton.id = "close-fx-settings";
  closeFxSettingsButton.textContent = "×";
  closeFxSettingsButton.setAttribute("aria-label", "Close effect settings");
  closeFxSettingsButton.addEventListener("click", closeFxSettings);

  header.append(fxSettingsTitle, closeFxSettingsButton);

  fxSettingsContent = document.createElement("div");
  fxSettingsContent.id = "fx-settings-content";

  panel.append(header, fxSettingsContent);
  fxSettingsOverlay.appendChild(panel);

  renderFxRacks();
}
