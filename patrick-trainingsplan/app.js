(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const number = new Intl.NumberFormat("de-DE", {maximumFractionDigits: 2});
  const dateFormat = new Intl.DateTimeFormat("de-DE", {day:"2-digit", month:"2-digit", year:"numeric"});
  const iconPaths = {
    weights:'<g transform="rotate(-32 12 12)"><path d="M7 12h10M2 12h2m16 0h2"/><rect x="4" y="7" width="3" height="10" rx="1"/><rect x="7" y="5" width="3" height="14" rx="1"/><rect x="14" y="5" width="3" height="14" rx="1"/><rect x="17" y="7" width="3" height="10" rx="1"/></g>',
    chart:'<path d="M3 4v16h18M7 15l4-5 4 2 5-7"/>',
    archive:'<path d="M5 10v10h14V10M10 13h4"/><rect x="3" y="5" width="18" height="5" rx="1.5"/>',
    calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>'
  };
  document.querySelectorAll("[data-icon]").forEach(node => {
    node.innerHTML = '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">' + iconPaths[node.dataset.icon] + '</svg>';
  });

  function overview(sessions) {
    const total = sessions.filter(s => s.done).length;
    $("completed-count").textContent = total;
    $("total-track-fill").style.width = (total / sessions.length * 100) + "%";
    $("total-track-fill").parentElement.setAttribute("aria-valuenow", total);
    $("week-summary").innerHTML = [1,2].map(week => {
      const completed = sessions.filter(s => s.week === week && s.done).length;
      return '<div class="weekrow"><b>Woche ' + week + '</b><small>' + completed + ' / 4 erledigt</small></div>';
    }).join("");
  }

  let selectedExercise = Journal.exercises[0].id;
  function labelSession(s) {
    return "Woche " + s.week + " · " + Journal.slots.find(slot => slot.id === s.slot).label;
  }
  function labelDate(s) {
    return s.date ? dateFormat.format(new Date(s.date + "T12:00:00")) : "Ohne Datum";
  }
  function descending(a,b) {
    return b.date.localeCompare(a.date) || b.week - a.week || b.slot - a.slot;
  }
  function rowsOf(session) {
    return Object.values(session.sets).flat().filter(row => row.done);
  }
  function better(a,b,exercise) {
    if (exercise.unit === "sec") return (b.value || 0) - (a.value || 0) || (b.kg || 0) - (a.kg || 0);
    return (b.kg || 0) - (a.kg || 0) || (b.value || 0) - (a.value || 0);
  }
  function labelSet(row,exercise) {
    const value = number.format(row.value);
    const kg = row.kg ? number.format(row.kg) + " kg" : "";
    if (exercise.unit === "sec") return value + " s" + (kg ? " · " + kg : "");
    return (kg ? kg + " × " : "") + value + " Wdh.";
  }
  function exerciseHistory(sessions) {
    const ex = Journal.exercises.find(item => item.id === selectedExercise);
    const history = sessions.filter(s => s.slot !== 4).map(s => {
      const sets = s.sets[ex.id].filter(row => row.done && row.value > 0);
      return { session:s, top:sets.sort((a,b) => better(a,b,ex))[0], count:sets.length };
    }).filter(item => item.top).sort((a,b) => descending(a.session,b.session));
    if (!history.length) {
      $("exercise-history").innerHTML = '<p class="empty-entry">Sobald du einen Satz für diese Übung abhakst, siehst du hier deinen Verlauf.</p>';
      return;
    }
    const best = history.map(entry => entry.top).sort((a,b) => better(a,b,ex))[0];
    const caption = ex.unit === "sec" ? "Längste Haltezeit" : (best.kg ? "Schwerster Satz" : "Meiste Wiederholungen");
    $("exercise-history").innerHTML = '<div class="best"><span>' + caption + '</span><b>' + labelSet(best,ex) + '</b></div>' +
      history.map(({session,top,count}) => '<div class="history-row"><div>' + labelSession(session) + '<small>' + labelDate(session) + ' · ' + count + (count === 1 ? ' Satz':' Sätze') + '</small></div><strong>' + labelSet(top,ex) + '</strong></div>').join("");
  }
  function progress(sessions) {
    const rows = sessions.flatMap(rowsOf);
    const lifted = sessions.filter(s => s.slot !== 4).reduce((sum,s) =>
      sum + Journal.exercises.filter(ex => ex.unit === "reps").reduce((vol,ex) =>
        vol + s.sets[ex.id].filter(row => row.done).reduce((subtotal,row) => subtotal + (row.kg || 0) * (row.value || 0),0),0),0);
    const mobility = sessions.reduce((sum,s) => sum + (s.slot === 4 && s.done ? (s.minutes || 0) : 0),0);
    const logged = sessions.filter(s => s.done || rowsOf(s).length || (s.slot === 4 && (s.note || s.minutes))).sort(descending);
    const metrics = [[number.format(rows.length),rows.length === 1 ? "Satz erledigt" : "Sätze erledigt"],[number.format(lifted)+" kg","Volumen¹"],[number.format(mobility)+" min","Mobility"]];
    $("progress-content").innerHTML =
      '<div class="metrics">' + metrics.map(([value,label]) => '<div class="metric"><b>'+value+'</b><span>'+label+'</span></div>').join("") + '</div>' +
      '<section class="progress-section"><h3>Leistung je Übung</h3><p class="intro">Vergleiche deinen besten Satz aus jeder Einheit.</p><label for="stat-exercise" class="sr">Übung auswählen</label><select id="stat-exercise">' +
      Journal.exercises.map(ex => '<option value="' + ex.id + '"' + (ex.id === selectedExercise ? ' selected':'') + '>' + ex.name + '</option>').join("") +
      '</select><div id="exercise-history"></div></section><section class="progress-section"><h3>Protokollierte Einheiten</h3>' +
      (logged.length ? logged.map(s => {
        const description = s.slot === 4 ? (s.minutes ? number.format(s.minutes) + ' min Mobility' : 'Mobility') : rowsOf(s).length + (rowsOf(s).length === 1 ? ' Satz' : ' Sätze');
        return '<div class="history-row"><div>' + labelSession(s) + '<small>' + labelDate(s) + ' · ' + description + '</small></div><strong>' + (s.done ? 'Abgeschlossen':'In Arbeit') + '</strong></div>';
      }).join("") : '<p class="empty-entry">Deine erste Einheit erscheint hier, sobald du einen Satz abhakst oder Mobility einträgst.</p>') +
      '</section><p style="font-size:.82rem;color:var(--muted);margin:18px 0 0;line-height:1.45">¹ Summe aus Gewicht × Wiederholungen aller abgehakten Sätze mit Gewicht.</p>';
    $("stat-exercise").onchange = e => {selectedExercise = e.target.value; exerciseHistory(sessions);};
    exerciseHistory(sessions);
  }

  // Register each area independently so future modules can supply their own view and data store.
  const areas = {
    training: { tab:$("tab-training"), panel:$("workout") },
    progress: { tab:$("tab-progress"), panel:$("progress"), show:() => progress(Journal.all()) }
  };
  let active = "training";
  function selectArea(name) {
    active = name;
    Object.entries(areas).forEach(([key,area]) => {
      area.panel.hidden = key !== name;
      if (key === name) area.tab.setAttribute("aria-current","page");
      else area.tab.removeAttribute("aria-current");
    });
    areas[name].show?.();
  }
  for (const [name,area] of Object.entries(areas)) area.tab.addEventListener("click",() => selectArea(name));
  function refreshNumbers() {
    const sessions = Journal.all();
    overview(sessions);
    if (active === "progress") progress(sessions);
  }
  window.addEventListener("journal-changed",refreshNumbers);

  const dialog = $("backup-dialog");
  let pending = null;
  function clearImport() {
    pending = null;
    $("import-confirm").hidden = true;
    $("import-file").value = "";
  }
  $("backup-button").onclick = () => {
    clearImport();
    $("backup-status").textContent = "";
    dialog.showModal();
  };
  $("close-backup").onclick = () => dialog.close();
  dialog.addEventListener("close",clearImport);
  $("export-data").onclick = () => {
    try {
      const blob = new Blob([Journal.exportData()],{type:"application/json"});
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.download = "patrick-training-" + new Date().toISOString().slice(0,10) + ".json";
      a.href = href; document.body.append(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href),60000);
      $("backup-status").textContent = "Die Sicherungsdatei wurde zum Download bereitgestellt.";
    } catch { $("backup-status").textContent = "Die Daten konnten nicht exportiert werden."; }
  };
  $("import-data").onclick = () => {clearImport(); $("backup-status").textContent=""; $("import-file").click();};
  $("import-file").onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > 2000000) throw new Error("Die Datei ist zu groß für eine Trainingssicherung.");
      const content = await file.text();
      const meta = JSON.parse(content);
      if (meta?.format !== "vachsystems.patrick.trainingsplan" || meta.version !== 1) throw new Error("Die Datei ist keine passende Trainingssicherung.");
      pending = content;
      $("import-confirm").hidden = false;
      $("backup-status").textContent = "Ausgewählt: " + file.name;
    } catch (error) {
      clearImport();
      $("backup-status").textContent = error instanceof SyntaxError ? "Die Datei enthält keine lesbare Sicherung." : error.message;
    }
  };
  $("cancel-import").onclick = () => {clearImport(); $("backup-status").textContent="Einlesen abgebrochen.";};
  $("apply-import").onclick = () => {
    if (pending === null) return;
    try {
      Journal.importData(pending);
      Workout.refresh(); clearImport();
      $("backup-status").textContent = "Deine Trainingseinträge wurden wiederhergestellt.";
    } catch(error) {
      $("backup-status").textContent = "Wiederherstellung fehlgeschlagen. " + error.message;
    }
  };
  Workout.init();
  refreshNumbers();
})();
