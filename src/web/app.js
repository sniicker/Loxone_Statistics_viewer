"use strict";

const byId = (id) => document.getElementById(id);
const fileInput = byId("import-files");
const importZone = byId("import-zone");
const importStatus = byId("import-status");
const saveStatus = byId("save-status");
const openStorage = byId("open-storage");
const openView = byId("open-view");
const numberedPath = /^\/ansicht\/(\d+)$/.exec(location.pathname);
const viewNumber = numberedPath ? Number(numberedPath[1]) : location.pathname === "/vergleich" ? 2 : 1;
const viewSuffix = viewNumber === 1 ? "" : viewNumber === 2 ? "/vergleich" : "/" + viewNumber;
const rangeFrom = byId("range-from");
const rangeTo = byId("range-to");
const seriesList = byId("series-list");
const seriesResize = byId("series-resize");
const statsBody = byId("stats-body");
const timeScroll = byId("time-scroll");
const axisSide = byId("axis-side");
const axisUnit = byId("axis-unit");
const axisMode = byId("axis-mode");
const axisMin = byId("axis-min");
const axisMax = byId("axis-max");
const exitButton = byId("exit-app");
const palette = [
  "#75e3cc", "#f7bd65", "#81a9ff", "#ff8c83", "#c79cff",
  "#aada76", "#6edafa", "#f1a3d8", "#fe8fb4", "#e4dc75",
  "#77b7a3", "#ed9e62", "#a9c5ff", "#f2a386", "#bbd989",
  "#ccb8ff", "#82dbc4", "#f6d2a0", "#86c2e9", "#d897e0",
];
const dateFormat = new Intl.DateTimeFormat("de-AT", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "UTC",
});
const numberFormat = new Intl.NumberFormat("de-AT", { maximumFractionDigits: 3 });
const displayValue = (value, unit) =>
  numberFormat.format(value) + (unit && unit !== "Zustand" ? " " + unit : "");

let series = [];
let range = null;
let extent = null;
let scaleLimits = new Map();
let axisSides = new Map();
let defaultSides = new Map();
let listHeight = null;
let listDrag = null;
let busy = true;
let saveTimer;
let tabPresence;
let tabReconnect;

const axesStore = { url: "/axes" + viewSuffix,
  snapshot: () => ({ scaleLimits: [...scaleLimits], axisSides: [...axisSides] }) };
const stateStore = { url: "/state" + viewSuffix,
  snapshot: () => ({ series, range, listHeight, ...(!axesStore.revision ? axesStore.snapshot() : {}) }) };
const stores = [stateStore, axesStore];

const chart = new TimeChart({
  canvas: byId("chart-canvas"),
  surface: byId("chart-surface"),
  tooltip: byId("chart-tooltip"),
  onRange: (next) => navigate(next),
});

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function setBusy(next) {
  busy = next;
  fileInput.disabled = next;
  exitButton.disabled = next;
  importZone.toggleAttribute("data-busy", next);
}

function reportImport(message, warning = false) {
  importStatus.textContent = message;
  importStatus.hidden = !message;
  importStatus.toggleAttribute("data-error", warning);
}

function reportSave(message, warning = false) {
  saveStatus.textContent = message;
  saveStatus.toggleAttribute("data-error", warning);
}

function updateExtent() {
  if (!series.length) {
    extent = null;
    return;
  }
  let start = Infinity;
  let end = -Infinity;
  for (const item of series) {
    start = Math.min(start, item.points[0][0]);
    end = Math.max(end, item.points[item.points.length - 1][0]);
  }
  start = Math.floor(start / 1000) * 1000;
  end = Math.ceil(end / 1000) * 1000;
  extent = { start, end: start === end ? end + 1000 : end };
}

function formatTimeRange(period) {
  return dateFormat.format(period.start) + " – " + dateFormat.format(period.end);
}

function syncInputs() {
  // CSV dates carry no offset. Encode and display their original clock times consistently.
  rangeFrom.value = range ? new Date(range.start).toISOString().slice(0, 19) : "";
  rangeTo.value = range ? new Date(range.end).toISOString().slice(0, 19) : "";
  rangeTo.setCustomValidity("");
}

function setRange(next) {
  range = next;
  syncInputs();
  render(false);
  scheduleSave();
}

function navigate(next) {
  if (!range || !extent) return;
  const min = Math.min(range.start, extent.start);
  const max = Math.max(range.end, extent.end);
  const span = Math.min(max - min, Math.max(1000, Math.round((next.end - next.start) / 1000) * 1000));
  const start = Math.max(min, Math.min(max - span, Math.round((next.start + next.end - span) / 2000) * 1000));
  const end = start + span;
  if (start !== range.start || end !== range.end) setRange({ start, end });
}

function buttonZoom(factor) {
  const center = (range.start + range.end) / 2;
  const half = (range.end - range.start) * factor / 2;
  navigate({ start: center - half, end: center + half });
}

function renderTimeScroll() {
  const span = range ? range.end - range.start : 0;
  const total = extent ? extent.end - extent.start : 0;
  byId("chart-scroll").hidden = !span || span >= total;
  if (!span || span >= total) return;
  timeScroll.max = (total - span) / 1000;
  timeScroll.value = (range.start - extent.start) / 1000;
  timeScroll.style.setProperty("--window-size", (span / total * 100) + "%");
  timeScroll.setAttribute("aria-valuetext", formatTimeRange(range));
}

function slideTime(start) {
  const span = range.end - range.start;
  const left = Math.max(extent.start, Math.min(start, extent.end - span));
  if (left !== range.start) setRange({ start: left, end: left + span });
}

function seriesUnit(item) {
  return item.unit || "Wert";
}

function isAxisSide(value) {
  return value === "left" || value === "right";
}

function sideFor(unit) {
  return axisSides.get(unit) || defaultSides.get(unit);
}

function replaceOptions(select, items) {
  const before = select.value;
  select.replaceChildren(...items.map(([value, name]) => new Option(name, value)));
  if (items.some(([value]) => value === before)) select.value = before;
}

function showAxisLimits(show) {
  byId("axis-limits").hidden = !show;
  axisMin.disabled = !show;
  axisMax.disabled = !show;
  axisMax.setCustomValidity("");
}

function syncAxisSettings() {
  axisSide.value = sideFor(axisUnit.value) || "left";
  const bounds = scaleLimits.get(axisUnit.value);
  axisMode.value = bounds ? "fixed" : "auto";
  axisMin.value = bounds?.min ?? "";
  axisMax.value = bounds?.max ?? "";
  showAxisLimits(!!bounds);
}

function renderAxisSettings() {
  const units = [...new Set(series.map(seriesUnit))];
  defaultSides = new Map(units.map((unit, index) => [unit, index % 2 ? "right" : "left"]));
  byId("axis-settings").hidden = !series.length;
  replaceOptions(axisUnit, units.map((unit) => [unit, unit]));
  syncAxisSettings();
}

function maxListHeight() {
  return Math.round(Math.max(180, Math.min(window.innerHeight * 0.68, 900)));
}

function syncListHeight() {
  seriesResize.hidden = !series.length;
  if (listHeight === null) seriesList.style.removeProperty("--series-list-height");
  else seriesList.style.setProperty("--series-list-height", listHeight + "px");
  if (seriesResize.hidden) return;
  seriesResize.setAttribute("aria-valuemin", "48");
  seriesResize.setAttribute("aria-valuemax", maxListHeight());
  seriesResize.setAttribute("aria-valuenow", Math.round(seriesList.getBoundingClientRect().height));
}

function resizeList(height) {
  listHeight = Math.round(Math.max(48, Math.min(height, maxListHeight())));
  syncListHeight();
}

function finishListResize() {
  if (!listDrag) return;
  if (listDrag.changed) scheduleSave();
  listDrag = null;
  document.body.removeAttribute("data-resizing-series");
}

function renderList() {
  const rows = document.createDocumentFragment();
  for (const item of series) {
    const row = node("li", "series-row");
    const label = node("label", "series-label");
    const selection = node("input");
    selection.type = "checkbox";
    selection.checked = item.visible;
    selection.addEventListener("change", () => {
      item.visible = selection.checked;
      render(false);
      scheduleSave();
    });
    const description = node("span", "series-text");
    const name = node("span", "series-name");
    description.append(
      name,
      node("span", "series-source", item.source.replace(/\.csv$/i, "")),
    );
    label.append(selection, description);
    const color = node("input", "series-color");
    color.type = "color";
    color.value = item.color;
    color.title = "Farbe ändern";
    color.addEventListener("input", () => {
      item.color = color.value;
      render(false);
      scheduleSave();
    });
    const edit = node("button", "series-edit", "✎");
    edit.type = "button";
    edit.title = "Anzeigenamen bearbeiten";
    const form = node("form", "series-rename");
    form.hidden = true;
    const input = node("input");
    input.type = "text";
    input.placeholder = item.name;
    input.setAttribute("aria-label", "Anzeigename");
    const apply = node("button", "", "✓");
    apply.type = "submit";
    apply.title = "Anzeigenamen speichern";
    const cancel = node("button", "", "×");
    cancel.type = "button";
    cancel.title = "Bearbeitung abbrechen";
    form.append(input, apply, cancel);

    function syncName() {
      const currentName = seriesName(item);
      name.textContent = currentName;
      selection.setAttribute("aria-label", currentName + " einblenden");
      color.setAttribute("aria-label", "Farbe für " + currentName);
      edit.setAttribute("aria-label", "Anzeigenamen bearbeiten für " + currentName);
    }

    function toggleEditor(editing) {
      form.hidden = !editing;
      label.hidden = editing;
      edit.hidden = editing;
      color.hidden = editing;
      if (editing) {
        input.value = seriesName(item);
        input.focus();
        input.select();
      } else {
        edit.focus();
      }
    }

    edit.addEventListener("click", () => toggleEditor(true));
    cancel.addEventListener("click", () => toggleEditor(false));
    form.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      toggleEditor(false);
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const nextName = input.value.trim() || item.name;
      if (nextName !== seriesName(item)) {
        if (nextName === item.name) delete item.displayName;
        else item.displayName = nextName;
        syncName();
        render(false);
        scheduleSave();
      }
      toggleEditor(false);
    });
    syncName();
    row.append(label, edit, color, form);
    rows.append(row);
  }
  seriesList.replaceChildren(rows);
  syncListHeight();
}

function rangeIndex(points, target, inclusive) {
  let low = 0;
  let high = points.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const time = points[middle][0];
    if (time < target || (inclusive && time === target)) low = middle + 1;
    else high = middle;
  }
  return low;
}

function renderStats(visible) {
  const rows = document.createDocumentFragment();
  for (const item of visible) {
    const first = rangeIndex(item.points, range.start, false);
    const last = rangeIndex(item.points, range.end, true);
    const values = item.points.slice(first, last).map((point) => point[1]);
    values.sort((a, b) => a - b);
    const count = values.length;
    const median = count % 2 ? values[(count - 1) / 2] : (values[count / 2 - 1] + values[count / 2]) / 2;
    const row = node("tr");
    const nameCell = node("td");
    const legend = node("div", "table-series");
    const line = node("span", "legend-line");
    line.style.backgroundColor = item.color;
    legend.append(line, node("span", "", seriesName(item)));
    nameCell.append(legend);
    row.append(nameCell);
    for (const value of [values[0], values[count - 1], median]) {
      row.append(node("td", "", count ? displayValue(value, item.unit) : "–"));
    }
    row.append(node("td", "", numberFormat.format(count)));
    rows.append(row);
  }
  statsBody.replaceChildren(rows);
  byId("stats-empty").hidden = visible.length > 0;
}

function render(rebuild = true) {
  if (rebuild) {
    renderList();
    renderAxisSettings();
  }
  const visible = series.filter((item) => item.visible);
  byId("series-count").textContent = visible.length + " / " + series.length;
  byId("sidebar-empty").hidden = !!series.length;
  byId("clear").hidden = !series.length;
  byId("select-all").disabled = visible.length === series.length;
  byId("select-none").disabled = !visible.length;
  for (const id of ["range-from", "range-to", "apply-range", "reset-range"]) byId(id).disabled = !extent;
  byId("zoom-in").disabled = !range || range.end - range.start <= 1000;
  byId("zoom-out").disabled = !range || (range.start <= extent.start && range.end >= extent.end);
  byId("data-span").textContent = extent ? formatTimeRange(extent) : "Noch keine Daten importiert";
  byId("chart-range").textContent = range ? formatTimeRange(range) : "Warte auf CSV-Import";
  const hasData = !!range && visible.some(({ points }) =>
    points[0][0] <= range.end && points[points.length - 1][0] >= range.start);
  byId("chart-empty").hidden = hasData;
  byId("empty-title").textContent = !series.length ? "Noch keine Messreihen"
    : !visible.length ? "Keine Messreihen eingeblendet" : "Keine Werte im Zeitraum";
  byId("empty-description").textContent = !series.length ? "Importiere Loxone-CSV-Dateien, um den Zeitverlauf zu sehen."
    : !visible.length ? "Wähle links mindestens eine Messreihe aus." : "Wähle einen anderen Zeitraum oder zeige den gesamten Zeitraum an.";
  chart.update(visible, range, scaleLimits, sideFor);
  renderTimeScroll();
  renderStats(visible);
}

function updateSaveStatus() {
  const failed = stores.find((store) => store.error);
  if (failed) reportSave(failed.error, true);
  else if (stores.some((store) => store.dirty || store.pending)) reportSave("Speichert lokal …");
  else reportSave("Lokal gespeichert");
}

function scheduleSave(store = stateStore) {
  if (!store.revision) return;
  store.dirty = true;
  updateSaveStatus();
  if (store === axesStore) {
    saveNow(store);
    return;
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow(store), 140);
}

function saveNow(store) {
  if (!store.pending && store.dirty && store.revision) {
    store.pending = saveChanges(store).finally(() => {
      store.pending = null;
      updateSaveStatus();
    });
  }
  return store.pending;
}

function flushSaves() {
  clearTimeout(saveTimer);
  const pending = stores.map(saveNow).filter(Boolean);
  return pending.length ? Promise.all(pending) : null;
}

async function saveChanges(store) {
  try {
    while (store.dirty) {
      store.dirty = false;
      const body = JSON.stringify(store.snapshot());
      const response = await fetch(store.url, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "If-Match": store.revision },
        body,
        keepalive: body.length <= 64000 && new Blob([body]).size <= 64000,
      });
      if (response.status === 412) {
        store.revision = null;
        store.error = "Daten wurden in einem anderen Tab gespeichert. Lade diese Seite neu.";
        return;
      }
      if (!response.ok) throw new Error("HTTP " + response.status);
      store.revision = response.headers.get("ETag");
    }
    store.error = null;
  } catch (error) {
    store.error = "Speichern fehlgeschlagen (" + error.message + ")";
  }
}

async function readStore(store) {
  const response = await fetch(store.url);
  if (!response.ok) throw new Error("HTTP " + response.status);
  const stored = await response.json();
  store.revision = response.headers.get("ETag");
  return stored;
}

function validBounds(bounds) {
  return bounds && Number.isFinite(bounds.min) && Number.isFinite(bounds.max)
    && bounds.min < bounds.max && Number.isFinite(bounds.max - bounds.min);
}

function validSavedSeries(item) {
  return item && typeof item.id === "string" && typeof item.name === "string"
    && typeof item.source === "string" && typeof item.unit === "string"
    && /^#[0-9a-f]{6}$/i.test(item.color) && typeof item.visible === "boolean"
    && Array.isArray(item.points) && item.points.length > 0
    && item.points.every((point, index) => Array.isArray(point) && Number.isFinite(point[0])
      && Math.abs(point[0]) <= 8.64e15 && Number.isFinite(point[1])
      && (!index || point[0] >= item.points[index - 1][0]));
}

function loadAxisSettings(settings, fromLegacy) {
  if (Array.isArray(settings.axisSides)) {
    axisSides = new Map(settings.axisSides.filter((entry) =>
      Array.isArray(entry) && typeof entry[0] === "string" && isAxisSide(entry[1])));
  } else if (fromLegacy) {
    const conflicting = new Set();
    for (const item of series) {
      if (!isAxisSide(item.axisSide)) continue;
      const unit = seriesUnit(item);
      if (axisSides.has(unit) && axisSides.get(unit) !== item.axisSide) conflicting.add(unit);
      axisSides.set(unit, item.axisSide);
    }
    for (const unit of conflicting) axisSides.delete(unit);
  }
  if (Array.isArray(settings.scaleLimits)) {
    scaleLimits = new Map(settings.scaleLimits.filter((entry) =>
      Array.isArray(entry) && typeof entry[0] === "string" && validBounds(entry[1])));
  }
  for (const item of series) delete item.axisSide;
}

async function load() {
  setBusy(true);
  reportSave("Lädt lokale Daten …");
  let stored = {};
  try {
    stored = await readStore(stateStore);
    if (stored.series !== undefined && (!Array.isArray(stored.series) || !stored.series.every(validSavedSeries))) {
      throw new Error("ungültige gespeicherte Messreihen");
    }
    series = stored.series || [];
    if (Number.isFinite(stored.listHeight)) listHeight = Math.round(Math.max(48, Math.min(900, stored.listHeight)));
    updateExtent();
    const savedRange = stored.range;
    range = extent && savedRange && Number.isFinite(savedRange.start) && Number.isFinite(savedRange.end)
      && savedRange.start < savedRange.end && Math.abs(savedRange.start) <= 8.64e15
      && Math.abs(savedRange.end) <= 8.64e15 ? savedRange : extent;
  } catch (error) {
    stateStore.revision = null;
    stateStore.error = "Lokaler Speicher nicht verfügbar (" + error.message + ")";
  }
  let settings = {};
  try {
    settings = await readStore(axesStore);
  } catch (error) {
    axesStore.error = "Y-Achsen konnten nicht geladen werden (" + error.message + ")";
  }
  const fromLegacy = !Array.isArray(settings.axisSides) && !Array.isArray(settings.scaleLimits);
  loadAxisSettings(fromLegacy ? stored : settings, fromLegacy);
  if (fromLegacy && (axisSides.size || scaleLimits.size)) scheduleSave(axesStore);
  if (series.length || stores.some((store) => store.error || store.pending)) updateSaveStatus();
  else reportSave("Lokaler Speicher");
  syncInputs();
  render();
  setBusy(false);
}

function mergeSeries(existing, imported) {
  const importedTimes = new Set(imported.points.map(([time]) => time));
  const points = existing.points.filter(([time]) => !importedTimes.has(time)).concat(imported.points);
  points.sort((a, b) => a[0] - b[0]);
  const step = imported.step && points.every(([, value]) => value === 0 || value === 1);
  return {
    ...imported, color: existing.color, visible: existing.visible, displayName: existing.displayName,
    points, step, unit: imported.step && !step ? existing.unit : imported.unit,
  };
}

async function importFiles(files) {
  if (busy || !files.length) return;
  setBusy(true);
  reportImport("Liest CSV-Dateien …");
  const importedSeries = new Map(series.map((item) => [item.id, item]));
  const usedColors = new Set(series.map((item) => item.color));
  const errors = [];
  let fileCount = 0;
  let invalidRows = 0;
  try {
    for (const file of files) {
      try {
        if (!/\.csv$/i.test(file.name)) throw new Error("Bitte eine CSV-Datei wählen.");
        const result = await parseLoxoneFile(file);
        for (const item of result.series) {
          const existing = importedSeries.get(item.id);
          if (existing) {
            importedSeries.set(item.id, mergeSeries(existing, item));
          } else {
            const color = palette.find((candidate) => !usedColors.has(candidate)) || palette[importedSeries.size % palette.length];
            usedColors.add(color);
            importedSeries.set(item.id, { ...item, color, visible: true });
          }
        }
        invalidRows += result.invalidRows;
        fileCount++;
      } catch (error) {
        errors.push(file.name + "\n" + error.message);
      }
    }
    if (fileCount) {
      const fullRange = !range || (range.start === extent.start && range.end === extent.end);
      series = [...importedSeries.values()];
      updateExtent();
      if (fullRange) range = extent;
      syncInputs();
      render();
      scheduleSave();
    }
    const summary = fileCount ? fileCount + (fileCount === 1 ? " Datei eingelesen" : " Dateien eingelesen") : "Keine Dateien eingelesen";
    const skipped = invalidRows ? ["Zeilen mit ungültigen Werten: " + invalidRows] : [];
    reportImport([summary, ...skipped, ...errors].join("\n"), !!(invalidRows || errors.length));
  } finally {
    setBusy(false);
  }
}

function changeAll(visible) {
  for (const item of series) item.visible = visible;
  renderList();
  render(false);
  scheduleSave();
}

async function endApp() {
  setBusy(true);
  for (const store of stores) {
    if (store.error && store.revision) store.dirty = true;
  }
  await flushSaves();
  if (stores.some((store) => store.error) &&
      !window.confirm("Die letzten Änderungen konnten nicht gespeichert werden. App trotzdem beenden?")) {
    setBusy(false);
    return;
  }
  try {
    const response = await fetch("/shutdown", { method: "POST" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const message = node("main", "closed-message panel");
    message.append(node("h2", "", "App beendet"), node("p", "", "Du kannst diesen Browser-Tab schließen."));
    document.querySelector(".workspace").replaceWith(message);
    document.querySelector(".header-actions").hidden = true;
  } catch (error) {
    reportSave("Beenden fehlgeschlagen (" + error.message + ")", true);
    setBusy(false);
  }
}

fileInput.addEventListener("change", () => {
  const files = Array.from(fileInput.files);
  fileInput.value = "";
  importFiles(files);
});
importZone.addEventListener("dragover", (event) => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = busy ? "none" : "copy";
  importZone.toggleAttribute("data-dragging", !busy);
});
importZone.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget || !importZone.contains(event.relatedTarget)) importZone.removeAttribute("data-dragging");
});
importZone.addEventListener("drop", (event) => {
  event.preventDefault();
  importZone.removeAttribute("data-dragging");
  importFiles(Array.from(event.dataTransfer.files));
});
byId("select-all").addEventListener("click", () => changeAll(true));
byId("select-none").addEventListener("click", () => changeAll(false));
byId("clear").addEventListener("click", () => {
  if (busy || !window.confirm("Alle importierten Messreihen aus dieser Ansicht entfernen?")) return;
  series = [];
  updateExtent();
  reportImport("");
  renderList();
  renderAxisSettings();
  setRange(null);
});
rangeFrom.addEventListener("input", () => rangeTo.setCustomValidity(""));
rangeTo.addEventListener("input", () => rangeTo.setCustomValidity(""));
byId("filters").addEventListener("submit", (event) => {
  event.preventDefault();
  const start = rangeFrom.valueAsNumber;
  const end = rangeTo.valueAsNumber;
  if (!(start < end)) {
    rangeTo.setCustomValidity("Das Ende muss nach dem Beginn liegen.");
    rangeTo.reportValidity();
    return;
  }
  setRange({ start, end });
});
byId("reset-range").addEventListener("click", () => setRange(extent));
byId("zoom-in").addEventListener("click", () => buttonZoom(.5));
byId("zoom-out").addEventListener("click", () => buttonZoom(2));
timeScroll.addEventListener("input", () => slideTime(extent.start + timeScroll.valueAsNumber * 1000));
timeScroll.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const offset = Math.max(1000, Math.round((range.end - range.start) / 20000) * 1000);
  slideTime(range.start + (event.key === "ArrowLeft" ? -offset : offset));
});
axisSide.addEventListener("change", () => {
  axisSides.set(axisUnit.value, axisSide.value);
  render(false);
  scheduleSave(axesStore);
});
axisUnit.addEventListener("change", syncAxisSettings);
axisMode.addEventListener("change", () => {
  if (axisMode.value === "fixed") {
    showAxisLimits(true);
    axisMin.focus();
    return;
  }
  showAxisLimits(false);
  if (scaleLimits.delete(axisUnit.value)) {
    render(false);
    scheduleSave(axesStore);
  }
});
axisMin.addEventListener("input", () => axisMax.setCustomValidity(""));
axisMax.addEventListener("input", () => axisMax.setCustomValidity(""));
byId("axis-scale-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const bounds = { min: axisMin.valueAsNumber, max: axisMax.valueAsNumber };
  if (!validBounds(bounds)) {
    axisMax.setCustomValidity("Gib ein Maximum über dem Minimum ein.");
    axisMax.reportValidity();
    return;
  }
  scaleLimits.set(axisUnit.value, bounds);
  render(false);
  scheduleSave(axesStore);
});
exitButton.addEventListener("click", endApp);
seriesResize.addEventListener("pointerdown", (event) => {
  if (listDrag || event.button !== 0) return;
  event.preventDefault();
  seriesResize.focus({ preventScroll: true });
  seriesResize.setPointerCapture(event.pointerId);
  listDrag = { pointerId: event.pointerId, y: event.clientY, height: seriesList.getBoundingClientRect().height, changed: false };
  document.body.setAttribute("data-resizing-series", "");
});
document.addEventListener("pointermove", (event) => {
  if (listDrag?.pointerId !== event.pointerId || (!listDrag.changed && event.clientY === listDrag.y)) return;
  listDrag.changed = true;
  resizeList(listDrag.height + event.clientY - listDrag.y);
});
for (const type of ["pointerup", "pointercancel"]) {
  document.addEventListener(type, (event) => {
    if (listDrag?.pointerId === event.pointerId) finishListResize();
  });
}
window.addEventListener("blur", finishListResize);
seriesResize.addEventListener("keydown", (event) => {
  const height = seriesList.getBoundingClientRect().height;
  const targets = { ArrowUp: height - 24, ArrowDown: height + 24, Home: 48, End: maxListHeight() };
  if (!Object.hasOwn(targets, event.key)) return;
  event.preventDefault();
  resizeList(targets[event.key]);
  scheduleSave();
});
window.addEventListener("resize", syncListHeight);

function connectTab() {
  clearTimeout(tabReconnect);
  if (tabPresence || exitButton.parentElement.hidden) return;
  const socket = new WebSocket("ws://" + location.host + "/tab/" + viewNumber);
  tabPresence = socket;
  socket.addEventListener("close", () => {
    if (tabPresence !== socket) return;
    tabPresence = null;
    tabReconnect = setTimeout(connectTab, 750);
  });
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushSaves();
});
window.addEventListener("pagehide", () => {
  flushSaves();
  clearTimeout(tabReconnect);
  const socket = tabPresence;
  tabPresence = null;
  socket?.close();
});
window.addEventListener("pageshow", connectTab);
if (viewNumber !== 1) document.title = "bitfux · Ansicht " + viewNumber;
openStorage.addEventListener("click", async () => {
  openStorage.disabled = true;
  try {
    const response = await fetch("/open-storage", { method: "POST" });
    if (!response.ok) throw new Error("HTTP " + response.status);
  } catch (error) {
    reportSave("Der Speicherort konnte nicht geöffnet werden (" + error.message + ").", true);
  } finally {
    openStorage.disabled = false;
  }
});
openView.addEventListener("click", async () => {
  const tab = window.open("about:blank", "_blank");
  if (!tab) {
    reportSave("Der Browser hat den neuen Tab blockiert.", true);
    return;
  }
  try {
    await flushSaves();
    if (tab.closed) return;
    const response = await fetch("/views/" + viewNumber, { method: "POST" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    tab.location.replace(location.origin + await response.text());
  } catch (error) {
    tab.close();
    reportSave("Der neue Tab konnte nicht geöffnet werden (" + error.message + ").", true);
  }
});

const licenseLink = byId("license-link");
const licenseDialog = byId("license-dialog");
const licenseStatus = byId("license-status");
let licenseTexts;

async function loadLicenseTexts() {
  const paths = [licenseLink.getAttribute("href"), "/LICENSE.de", "/LOGO-LICENSE.md"];
  try {
    const [mit, mitDe, logo] = await Promise.all(paths.map(async (path) => {
      const response = await fetch(path);
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.text();
    }));
    const [, logoDe, logoEn] = logo.split(/^## (?:Deutsch|English)[ \t]*\r?$/m);
    if (!logoDe?.trim() || !logoEn?.trim()) throw new Error("Unvollständige Logo-Lizenz");
    byId("mit-license").textContent = mit;
    byId("mit-license-de").textContent = mitDe;
    byId("logo-license").textContent = logoDe.trim();
    byId("logo-license-en").textContent = logoEn.trim();
    byId("license-texts").hidden = false;
    licenseStatus.hidden = true;
  } catch {
    licenseStatus.textContent = "Die lokalen Lizenztexte konnten nicht geladen werden.";
    licenseTexts = null;
  }
}

licenseLink.addEventListener("click", (event) => {
  event.preventDefault();
  licenseDialog.showModal();
  licenseTexts ??= loadLicenseTexts();
});
byId("license-close").addEventListener("click", () => licenseDialog.close());
licenseDialog.addEventListener("close", () => licenseLink.focus({ preventScroll: true }));

connectTab();
load();
