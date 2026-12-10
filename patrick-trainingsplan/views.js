/* Bedienoberfläche für die acht Einheiten des Trainingsplans. */
(() => {
  "use strict";

  const selectionKey = "vachsystems:patrick:trainingsauswahl:v1";
  const check = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg>';
  const chevron = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5"/></svg>';
  let root;
  let week = 1;
  let slot = 1;
  let openExercise = "squat";
  let session;
  let confirmPartial = false;
  let pendingRefresh = false;
  let stopChanges;
  let announcementTimer;

  function escapeText(text) {
    return String(text).replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function today() {
    const date = new Date();
    const part = value => String(value).padStart(2, "0");
    return [date.getFullYear(), part(date.getMonth() + 1), part(date.getDate())].join("-");
  }

  function signal() {
    window.dispatchEvent(new Event("journal-changed"));
  }

  function countSets(entries) {
    return entries.reduce((sum, item) => sum + Number(item.done), 0);
  }

  function status(message, error = false) {
    const output = root.querySelector(".wt-status");
    if (!output) return;
    clearTimeout(announcementTimer);
    output.classList.toggle("wt-error", error);
    output.textContent = message;
    if (!error && message) announcementTimer = setTimeout(() => {
      const current = root.querySelector(".wt-status");
      if (current) current.textContent = "";
    }, 2700);
  }

  function record(action, message) {
    try {
      session = action();
      if (!session.date) session = Journal.update(week, slot, { date: today() });
      signal();
      if (message) status(message);
      return true;
    } catch {
      status("Speichern fehlgeschlagen. Prüfe, ob dein Browser Website-Daten zulässt.", true);
      return false;
    }
  }

  function initialSelection() {
    try {
      const pair = JSON.parse(localStorage.getItem(selectionKey));
      if (Array.isArray(pair) && [1, 2].includes(pair[0]) && [1, 2, 3, 4].includes(pair[1])) {
        [week, slot] = pair;
        return;
      }
    } catch { /* Die Auswahl bleibt auch bei gesperrtem Speicher bedienbar. */ }
    const next = Journal.all().find(item => !item.done);
    if (next) ({ week, slot } = next);
  }

  function choose(nextWeek, nextSlot) {
    week = nextWeek;
    slot = nextSlot;
    openExercise = "squat";
    confirmPartial = false;
    try { localStorage.setItem(selectionKey, JSON.stringify([week, slot])); } catch {}
    render();
    signal();
  }

  function selector() {
    const weeks = [1, 2].map(n => '<button type="button" class="wt-week" data-week="' + n +
      '" aria-pressed="' + (n === week) + '">Woche ' + n + '</button>').join("");
    const days = Journal.slots.map(day => {
      const entry = Journal.get(week, day.id);
      return '<button type="button" class="wt-day" data-slot="' + day.id + '" aria-pressed="' +
        (slot === day.id) + '"><span class="wt-dayname">' + day.day +
        '</span><strong>' + day.label + '</strong>' + (entry.done ?
          '<span class="wt-daycheck" aria-label="abgeschlossen">' + check + '</span>' : "") + '</button>';
    }).join("");
    return '<div class="wt-selector"><div class="wt-selecthead"><div class="wt-weeks" role="group" aria-label="Trainingswoche">' +
      weeks + '</div><label class="wt-date"><span>Trainingsdatum</span><input data-field="date" type="date" value="' +
      (session.date || today()) + '"' + (session.done ? " disabled" : "") + '></label></div>' +
      '<div class="wt-days" role="group" aria-label="Einheit auswählen">' + days + '</div></div>';
  }

  function setRow(exercise, row, index) {
    const disabled = session.done ? " disabled" : "";
    const seconds = exercise.unit === "sec";
    const identify = ' data-id="' + exercise.id + '" data-index="' + index + '"';
    const name = exercise.name + ", Satz " + (index + 1);
    const kg = row.kg === null ? "" : String(row.kg).replace(".", ",");
    const value = row.value === null ? "" : String(row.value);
    return '<div class="wt-set' + (row.done ? ' wt-set-done' : '') + '" data-row="' + index + '">' +
      '<span class="wt-set-number">' + (index + 1) + '</span>' +
      '<input type="text" inputmode="decimal" autocomplete="off" placeholder="–" aria-label="' + name +
      ', Gewicht in Kilogramm" data-field="kg"' + identify + ' value="' + kg + '"' + disabled + '>' +
      '<input type="text" inputmode="numeric" autocomplete="off" placeholder="–" aria-label="' + name +
      (seconds ? ', Dauer in Sekunden' : ', Wiederholungen') + '" data-field="value"' + identify + ' value="' +
      value + '"' + disabled + '><button type="button" class="wt-check" data-action="set"' + identify +
      ' aria-label="' + name + ' erledigt" aria-pressed="' + row.done + '"' + disabled + '>' + check + '</button></div>';
  }

  function exercisePanel(exercise) {
    const rows = session.sets[exercise.id];
    const expanded = openExercise === exercise.id;
    const seconds = exercise.unit === "sec";
    const bodyweight = seconds || exercise.id === "hyper";
    const count = countSets(rows);
    const goal = rows.length + ' × ' + exercise.target[week - 1] + (seconds ? ' Sek.' : ' Wdh.');
    const details = [];
    if (!seconds) details.push('<span><abbr title="Maximalgewicht für eine Wiederholung">1RM</abbr> · ' + exercise.intensity + ' %</span>');
    if (exercise.hint) details.push('<span>' + exercise.hint + '</span>');
    if (bodyweight) details.push('<span>Ohne Zusatzgewicht kannst du kg frei lassen.</span>');
    return '<section class="wt-ex" data-ex="' + exercise.id + '"><h3><button type="button" id="wt-title-' +
      exercise.id + '" class="wt-ex-head" data-action="open" data-id="' + exercise.id + '" aria-expanded="' +
      expanded + '" aria-controls="wt-detail-' + exercise.id + '"><span class="wt-ex-name"><small>' +
      exercise.group + '</small><strong>' + exercise.name + '</strong></span><span class="wt-ex-goal">' +
      goal + '</span><span class="wt-ex-progress" aria-label="' + count + ' von ' + rows.length + ' Sätzen erledigt"' +
      (count ? '' : ' hidden') + '>' + count + '/' + rows.length + '</span><span class="wt-chevron">' + chevron +
      '</span></button></h3><div class="wt-detail" id="wt-detail-' + exercise.id + '" role="region" aria-labelledby="wt-title-' +
      exercise.id + '"' + (expanded ? '' : ' hidden') + '><div class="wt-meta">' + details.join("") +
      '</div><div class="wt-labels" aria-hidden="true"><span>Satz</span><span>' + (bodyweight ? 'Zusatz-kg' : 'Gewicht (kg)') +
      '</span><span>' + (seconds ? 'Sekunden' : 'Wdh.') + '</span><span>Fertig</span></div>' +
      rows.map((row, i) => setRow(exercise, row, i)).join("") + '</div></section>';
  }

  function footer() {
    const allSets = Object.values(session.sets).flat();
    if (confirmPartial && !session.done) {
      return '<div class="wt-confirm" role="group" aria-label="Einheit abschließen"><p>' + countSets(allSets) +
        ' von ' + allSets.length + ' Sätzen sind abgehakt. Möchtest du die Einheit so abschließen?</p>' +
        '<div><button type="button" class="wt-primary" data-action="confirm">So abschließen</button> ' +
        '<button type="button" class="wt-secondary" data-action="cancel">Weiter trainieren</button></div></div>';
    }
    return '<div class="wt-finish"><button type="button" class="' + (session.done ? 'wt-secondary' : 'wt-primary') +
      '" data-action="' + (session.done ? 'reopen' : 'finish') + '">' +
      (session.done ? 'Einheit wieder öffnen' : 'Einheit abschließen') + '</button></div>';
  }

  function strength() {
    return '<div class="wt-heading"><div><h2>Übungsprotokoll</h2><p>9 Übungen · 90 Sek. Satzpause</p></div>' +
      '<div class="wt-progress"><span class="wt-count"></span><progress aria-label="Erledigte Sätze"></progress></div>' +
      '</div><div class="wt-sheet">' + Journal.exercises.map(exercisePanel).join("") + '</div>';
  }

  function mobility() {
    const disabled = session.done ? " disabled" : "";
    return '<div class="wt-heading"><div><h2>Mobility</h2><p>Beweglichkeit · einmal pro Woche</p></div></div>' +
      '<div class="wt-mobility"><label>Dauer (Minuten)<input data-field="minutes" inputmode="decimal" type="text" value="' +
      (session.minutes === null ? "" : String(session.minutes).replace(".", ",")) + '" placeholder="–"' +
      disabled + '></label><label>Notizen<textarea data-field="note" rows="3" placeholder="Welche Übungen hast du gemacht?"' +
      disabled + '>' + escapeText(session.note) + '</textarea></label></div>';
  }

  function updateCount() {
    const entries = Object.values(session.sets).flat();
    const progress = root.querySelector(".wt-progress progress");
    if (progress) {
      const count = countSets(entries);
      progress.max = entries.length;
      progress.value = count;
      root.querySelector(".wt-count").textContent = count + " / " + entries.length + " Sätze";
    }
  }

  function render() {
    session = Journal.get(week, slot);
    const announcement = root.querySelector(".wt-status");
    const previousMessage = announcement ? announcement.textContent : "";
    const previousError = announcement?.classList.contains("wt-error");
    root.innerHTML = selector() + (session.done ? '<p class="wt-complete">' + check +
      'Einheit abgeschlossen</p>' : '') + (slot === 4 ? mobility() : strength()) +
      '<div class="wt-bottom">' + footer() + '</div><div class="wt-status' +
      (previousError ? ' wt-error' : '') + '" role="status" aria-live="polite">' +
      escapeText(previousMessage) + '</div>';
    updateCount();
  }

  function updateRow(id, index) {
    const panel = root.querySelector('[data-ex="' + id + '"]');
    const rows = session.sets[id];
    const count = countSets(rows);
    const cell = panel.querySelector('[data-row="' + index + '"]');
    const done = rows[index].done;
    cell.classList.toggle("wt-set-done", done);
    cell.querySelector(".wt-check").setAttribute("aria-pressed", done);
    const badge = panel.querySelector(".wt-ex-progress");
    badge.hidden = count === 0;
    badge.textContent = count + "/" + rows.length;
    badge.setAttribute("aria-label", count + " von " + rows.length + " Sätzen erledigt");
    updateCount();
    if (confirmPartial) {
      confirmPartial = false;
      root.querySelector(".wt-bottom").innerHTML = footer();
    }
  }

  function togglePanel(id) {
    openExercise = id === openExercise ? "" : id;
    root.querySelectorAll(".wt-ex").forEach(panel => {
      const open = panel.dataset.ex === openExercise;
      panel.querySelector(".wt-ex-head").setAttribute("aria-expanded", open);
      panel.querySelector(".wt-detail").hidden = !open;
    });
  }

  function validateNumber(input) {
    const text = input.value.trim().replace(",", ".");
    if (text === "") return null;
    const integer = input.dataset.field === "value";
    const number = Number(text);
    const valid = (integer ? /^\d+$/.test(text) && Number.isSafeInteger(number) :
      /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) && Number.isFinite(number));
    return valid ? number : NaN;
  }

  function handleInput(event) {
    const input = event.target;
    const { field, id, index } = input.dataset;
    if (!field || field === "date" || session.done) return;
    const value = field === "note" ? input.value : validateNumber(input);
    if (Number.isNaN(value)) {
      const message = field === "value" ? "Bitte eine ganze Zahl ab 0 eintragen." : "Bitte eine Zahl ab 0 eintragen.";
      input.setCustomValidity(message);
      input.setAttribute("aria-invalid", "true");
      status(message + " Die Eingabe ist noch nicht gespeichert.", true);
      return;
    }
    input.setCustomValidity("");
    input.removeAttribute("aria-invalid");
    const rowIndex = Number(index);
    if (id) {
      const patch = { [field]: value };
      if (field === "value" && !(value > 0)) patch.done = false;
      if (record(() => Journal.set(week, slot, id, rowIndex, patch), "Gespeichert")) updateRow(id, rowIndex);
    } else {
      record(() => Journal.update(week, slot, { [field]: value }), "Gespeichert");
    }
  }

  function toggleSet(button) {
    const { id, index } = button.dataset;
    const rowIndex = Number(index);
    const panel = button.closest(".wt-ex");
    const cell = button.closest(".wt-set");
    const valueField = cell.querySelector('[data-field="value"]');
    const invalid = cell.querySelector('[aria-invalid="true"]');
    if (invalid) {
      invalid.focus();
      invalid.reportValidity();
      return;
    }
    const prior = session.sets[id][rowIndex];
    if (!prior.done && !(prior.value > 0)) {
      const unit = id === "plank" ? "Sekunden" : "Wiederholungen";
      const message = "Trag zuerst die geschafften " + unit + " ein.";
      valueField.focus();
      status(message, true);
      return;
    }
    if (record(() => Journal.set(week, slot, id, rowIndex, { done: !prior.done }),
      prior.done ? "Haken entfernt" : "Satz abgehakt")) updateRow(panel.dataset.ex, rowIndex);
  }

  function finish(action) {
    const invalid = root.querySelector('[aria-invalid="true"]');
    if (invalid) {
      const panel = invalid.closest(".wt-ex");
      if (panel && openExercise !== panel.dataset.ex) togglePanel(panel.dataset.ex);
      invalid.focus();
      invalid.reportValidity();
      return;
    }
    if (action === "cancel") {
      confirmPartial = false;
      root.querySelector(".wt-bottom").innerHTML = footer();
      root.querySelector('[data-action="finish"]').focus();
      return;
    }
    if (action === "finish" && slot !== 4) {
      const entries = Object.values(session.sets).flat();
      const completed = countSets(entries);
      if (!completed) {
        status("Hake mindestens einen Satz ab, um das Training abzuschließen.", true);
        return;
      }
      if (completed < entries.length) {
        confirmPartial = true;
        root.querySelector(".wt-bottom").innerHTML = footer();
        root.querySelector('[data-action="confirm"]').focus();
        return;
      }
    }
    confirmPartial = false;
    const done = action !== "reopen";
    if (record(() => Journal.update(week, slot, { done }), done ? "Einheit abgeschlossen" : "Einheit wieder geöffnet")) {
      render();
      root.querySelector('.wt-bottom button').focus({ preventScroll: true });
    }
  }

  function handleClick(event) {
    const button = event.target.closest("button");
    if (!button || !root.contains(button) || button.disabled) return;
    const { week: nextWeek, slot: nextSlot, action, id } = button.dataset;
    if (nextWeek || nextSlot) {
      const invalid = root.querySelector('[aria-invalid="true"]');
      if (invalid) {
        const panel = invalid.closest(".wt-ex");
        if (panel && openExercise !== panel.dataset.ex) togglePanel(panel.dataset.ex);
        invalid.focus();
        invalid.reportValidity();
        return;
      }
      const focus = nextWeek ? '[data-week="' + nextWeek + '"]' : '[data-slot="' + nextSlot + '"]';
      choose(nextWeek ? Number(nextWeek) : week, nextSlot ? Number(nextSlot) : slot);
      root.querySelector(focus).focus({ preventScroll: true });
    } else if (action === "open") togglePanel(id);
    else if (action === "set") toggleSet(button);
    else if (action) finish(action);
  }

  function refresh() {
    if (!root) return;
    confirmPartial = false;
    render();
    signal();
  }

  function init() {
    const element = document.getElementById("workout");
    if (!element || root === element) return;
    if (stopChanges) stopChanges();
    root = element;
    initialSelection();
    render();
    root.addEventListener("click", handleClick);
    root.addEventListener("input", handleInput);
    root.addEventListener("change", event => {
      const input = event.target;
      if (input.dataset.field !== "date" || session.done) return;
      if (!input.value || !input.validity.valid) {
        input.value = session.date || today();
        return;
      }
      if (!record(() => Journal.update(week, slot, { date: input.value }), "Datum gespeichert")) {
        input.value = session.date || today();
      }
    });
    stopChanges = Journal.onChange(() => {
      // Eingaben bleiben beim Tippen fokussiert, auch wenn ein zweiter Tab speichert.
      if (root.contains(document.activeElement) && document.activeElement.matches("input,textarea")) {
        pendingRefresh = true;
      } else refresh();
    });
    root.addEventListener("focusout", () => {
      if (!pendingRefresh) return;
      setTimeout(() => {
        if (!pendingRefresh || (root.contains(document.activeElement) && document.activeElement.matches("input,textarea"))) return;
        pendingRefresh = false;
        refresh();
      }, 0);
    });
  }

  window.Workout = { init, refresh, get selection() { return { week, slot }; } };
})();
