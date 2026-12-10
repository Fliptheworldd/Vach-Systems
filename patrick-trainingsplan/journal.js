/* Trainingsvorgaben für Woche 1 und 2 sowie das persönliche Satzprotokoll. */
(() => {
  "use strict";

  const exercises = [
    { id: "squat", name: "Kniebeugen", group: "Beine / Po", intensity: 55, sets: [2, 3], target: ["20", "20"], hint: "Einstieg an der Multipresse" },
    { id: "curl", name: "Beinbeuger am Gerät", group: "Beinbeuger", intensity: 55, sets: [2, 3], target: ["20", "20"] },
    { id: "chest", name: "Brustpresse", group: "Brust", intensity: 55, sets: [3, 3], target: ["20", "20"] },
    { id: "lat", name: "Latzug", group: "Rücken", intensity: 55, sets: [2, 3], target: ["20", "20"] },
    { id: "incline", name: "Incline Press", group: "Brust", intensity: 65, sets: [2, 3], target: ["15", "15"] },
    { id: "row", name: "Kabelrudern", group: "Rücken", intensity: 55, sets: [3, 3], target: ["20", "20"] },
    { id: "hyper", name: "Hyperextensions", group: "Unterer Rücken", intensity: 55, sets: [3, 3], target: ["20", "25"] },
    { id: "lateral", name: "Seitheben", group: "Schultern", intensity: 55, sets: [3, 3], target: ["20", "20"] },
    { id: "plank", name: "Planks", group: "Bauch", intensity: 55, sets: [3, 3], target: ["30–45", "45–60"], unit: "sec" }
  ].map(exercise => ({ unit: "reps", hint: "", pause: 90, ...exercise }));

  const slots = [
    { id: 1, label: "Training 1", day: "Montag" },
    { id: 2, label: "Training 2", day: "Mittwoch" },
    { id: 3, label: "Training 3", day: "Freitag" },
    { id: 4, label: "Mobility", day: "Sonntag" }
  ];
  const prefix = "vachsystems:patrick:training:v1:";
  const baseKey = prefix + "basis";
  const format = "vachsystems.patrick.trainingsplan";
  const sessionFields = ["date", "done", "note", "minutes"];
  const setFields = ["kg", "value", "done"];

  function emptySession(week, slot) {
    if (![1, 2].includes(week) || !slots.some(item => item.id === slot)) {
      throw new Error("Unbekannte Trainingswoche oder Einheit.");
    }
    const sets = {};
    if (slot !== 4) {
      for (const exercise of exercises) {
        sets[exercise.id] = Array.from({ length: exercise.sets[week - 1] }, () => ({
          kg: null, value: null, done: false
        }));
      }
    }
    return { week, slot, date: "", done: false, note: "", minutes: null, sets };
  }

  function assert(valid) {
    if (!valid) throw new Error("Die Trainingsdaten enthalten einen ungültigen Eintrag.");
  }

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function validDate(value) {
    if (value === "") return true;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T12:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function validateFields(record, fields) {
    assert(isRecord(record));
    for (const field of fields) {
      const value = record[field];
      switch (field) {
        case "done":
          assert(typeof value === "boolean");
          break;
        case "date":
          assert(validDate(value));
          break;
        case "note":
          assert(typeof value === "string");
          break;
        default:
          assert(value === null || (Number.isFinite(value) && value >= 0));
          if (field === "value") assert(value === null || Number.isSafeInteger(value));
      }
    }
  }

  function applyPatch(record, patch, allowed) {
    assert(isRecord(patch));
    for (const field of Object.keys(patch)) {
      assert(allowed.includes(field));
      record[field] = patch[field];
    }
    validateFields(record, allowed);
  }

  function fieldsFrom(record, fields) {
    return Object.fromEntries(fields.map(field => [field, record[field]]));
  }

  function readItem(key) {
    // When storage is disabled the plan can still open. Writes surface the browser error.
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      if (error.name === "SecurityError") return null;
      throw error;
    }
  }

  function readBase() {
    const raw = readItem(baseKey);
    return raw ? JSON.parse(raw) : { generation: "initial", sessions: [] };
  }

  function sessionKey(base, week, slot) {
    return prefix + base.generation + ":" + week + ":" + slot + ":";
  }

  function get(week, slot, base = readBase()) {
    const blank = emptySession(week, slot);
    const session = base.sessions.find(item => item.week === week && item.slot === slot) || blank;
    // The base and its session objects come from a fresh JSON parse on each public read.
    const key = sessionKey(base, week, slot);
    const metadata = readItem(key + "meta");
    if (metadata) Object.assign(session, JSON.parse(metadata));
    for (const [id, rows] of Object.entries(session.sets)) {
      rows.forEach((row, index) => {
        const saved = readItem(key + id + ":" + index);
        if (saved) rows[index] = JSON.parse(saved);
      });
    }
    return session;
  }

  function set(week, slot, id, index, patch) {
    const base = readBase();
    const session = get(week, slot, base);
    const rows = session.sets[id];
    assert(Array.isArray(rows) && Number.isInteger(index) && index >= 0 && index < rows.length);
    const row = rows[index];
    applyPatch(row, patch, setFields);
    // Each set has an independent key so work in another tab on other sets is preserved.
    window.localStorage.setItem(sessionKey(base, week, slot) + id + ":" + index, JSON.stringify(row));
    return session;
  }

  function update(week, slot, patch) {
    const base = readBase();
    const session = get(week, slot, base);
    applyPatch(session, patch, sessionFields);
    const metadata = fieldsFrom(session, sessionFields);
    window.localStorage.setItem(sessionKey(base, week, slot) + "meta", JSON.stringify(metadata));
    return session;
  }

  function all() {
    const base = readBase();
    return [1, 2].flatMap(week => slots.map(slot => get(week, slot.id, base)));
  }

  function exportData() {
    return JSON.stringify({ format, version: 1, sessions: all() }, null, 2);
  }

  function importData(source) {
    let file;
    try {
      file = JSON.parse(source);
    } catch {
      throw new Error("Diese Datei enthält keine lesbare JSON-Sicherung.");
    }
    if (!isRecord(file) || file.format !== format || file.version !== 1) {
      throw new Error("Diese Datei ist keine passende Trainingsplan-Sicherung.");
    }
    assert(Array.isArray(file.sessions) && file.sessions.length === 8);
    const seen = new Set();
    const sessions = file.sessions.map(raw => {
      assert(isRecord(raw));
      const session = emptySession(raw.week, raw.slot);
      const key = raw.week + ":" + raw.slot;
      assert(!seen.has(key));
      seen.add(key);
      validateFields(raw, sessionFields);
      Object.assign(session, fieldsFrom(raw, sessionFields));
      assert(isRecord(raw.sets) && Object.keys(raw.sets).length === Object.keys(session.sets).length);
      for (const [id, rows] of Object.entries(session.sets)) {
        const imported = raw.sets[id];
        assert(Array.isArray(imported) && imported.length === rows.length);
        session.sets[id] = imported.map(row => {
          validateFields(row, setFields);
          return fieldsFrom(row, setFields);
        });
      }
      return session;
    });
    const previous = readBase().generation;
    const generation = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    // Switching generations replaces the entire plan in a single atomic write.
    const storage = window.localStorage;
    storage.setItem(baseKey, JSON.stringify({ generation, sessions }));
    const oldPrefix = prefix + previous + ":";
    const oldKeys = [];
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (key && key.startsWith(oldPrefix)) oldKeys.push(key);
    }
    oldKeys.forEach(key => storage.removeItem(key));
    return sessions;
  }

  function onChange(listener) {
    const handle = event => {
      if (event.key === null || event.key.startsWith(prefix)) listener();
    };
    window.addEventListener("storage", handle);
    return () => window.removeEventListener("storage", handle);
  }

  window.Journal = Object.freeze({ exercises, slots, get, set, update, all, exportData, importData, onChange });
})();
