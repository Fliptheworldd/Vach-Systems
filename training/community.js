import { action, byId, modal, node, options, result } from "./view.js";

const dateFormat = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" });
const milestones = [3, 7, 14];

function firstName(member) {
  const first = String(member?.display_name || "").trim().split(/\s+/)[0];
  return first && !first.includes("@") ? first : "Teammitglied";
}

function count(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function time(value) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function latestFirst(a, b) {
  return time(b.completed_at || b.updated_at) - time(a.completed_at || a.updated_at);
}

function labelFor(entry) {
  const timestamp = time(entry.completed_at || entry.updated_at);
  const title = entry.payload?.title || "Training";
  return timestamp ? dateFormat.format(timestamp) + " · " + title : title;
}

function stat(label, value) {
  const group = node("div");
  group.append(node("dt", label), node("dd", value ?? "–"));
  return group;
}

export function showTeam(members, summary) {
  const content = modal("Teamübersicht");
  const byUser = new Map(summary.map(row => [row.user_id, row]));
  for (const member of members) {
    const row = byUser.get(member.user_id);
    const completed = count(row?.completed_count);
    const section = node("section", undefined, "team-member");
    const stats = node("dl", undefined, "team-stats");
    stats.append(stat("Absolviert", completed), stat("Bewusst ausgelassen", count(row?.skipped_count)),
      stat("Aktuelle Serie", count(row?.current_streak)));
    section.append(node("h3", firstName(member)), stats);
    const last=time(row?.last_activity_at);
    if(last && ["completed","skipped"].includes(row?.last_activity_status)) {
      const when=new Intl.DateTimeFormat("de-DE",{dateStyle:"medium"}).format(last);
      section.append(node("p","Zuletzt am "+when+(row.last_activity_status==="completed" ? " absolviert." : " bewusst übersprungen."),"mini"));
    }
    const reached = milestones.filter(value => completed !== null && value <= completed);
    if (reached.length) {
      section.append(node("p", "Meilensteine erreicht · " + reached.join(" / ") + " Trainingstage", "mini"));
    }
    content.append(section);
  }
  if (!members.length) content.append(node("p", "Keine Teammitglieder verfügbar.", "empty"));
  content.append(node("p", "Die Serie zählt abgeschlossene Trainingstage seit dem letzten bewusst übersprungenen Tag. Pausen und offene Tage sind neutral.", "mini"));
}

// Show only completed sets and the fields explicitly described by the sharing confirmation.
function records(detail, entry) {
  const sets = Array.isArray(entry.payload?.sets) ? entry.payload.sets.filter(row => row?.done) : [];
  const groups = new Map();
  for (const row of sets) {
    if (!groups.has(row.exerciseId)) groups.set(row.exerciseId, []);
    groups.get(row.exerciseId).push(row);
  }
  for (const rows of groups.values()) {
    const line = node("p");
    const exercise = rows[0].name || "Übung";
    line.append(node("strong", exercise), node("br"),
      document.createTextNode(rows.map(row => "Satz " + row.number + " · " + result(row)).join(" / ")));
    detail.append(line);
  }
  if (!sets.length) detail.append(node("p", "Keine einzelnen Sätze protokolliert.", "mini"));
}

export function showShared(shared, members) {
  const content = modal("Mit mir geteilt");
  const names = new Map(members.map(member => [member.user_id, firstName(member)]));
  const entries = shared.filter(entry => entry.status === "completed" && names.has(entry.user_id)).sort(latestFirst);
  if (!entries.length) content.append(node("p", "Für dich wurde noch keine Einheit freigegeben.", "empty"));
  for (const entry of entries) {
    const detail = node("details", undefined, "history-entry");
    detail.setAttribute("data-shared-session",entry.user_id+":"+entry.session_key);
    detail.append(node("summary", names.get(entry.user_id) + " · " + labelFor(entry)));
    records(detail, entry);
    content.append(detail);
  }
}

function dialogContains(el) {
  return byId("dialog").open && el.isConnected;
}

export function showOwnHistory({owner, sessions, members, grants, onShare, onRevoke, onRefresh}) {
  const content = modal("Mein Verlauf");
  const root = node("div");
  content.append(root);
  const recipients = members.filter(member => member.user_id !== owner);
  const ownGrants = grants.filter(grant => grant.owner_id === owner);
  const entries = sessions.filter(entry => entry.user_id === owner && ["completed", "skipped"].includes(entry.status)).sort(latestFirst);
  let saving = false;
  if (!entries.length) root.append(node("p", "Dein Verlauf beginnt mit der ersten abgeschlossenen oder bewusst ausgelassenen Einheit.", "empty"));
  for (const entry of entries) {
    const detail = node("details", undefined, "history-entry");
    detail.append(node("summary", labelFor(entry) + (entry.status === "skipped" ? " · Ausgelassen" : "")));
    root.append(detail);
    if (entry.status === "skipped") continue;
    records(detail, entry);
    const controls = node("div", undefined, "sharing-controls");
    detail.append(controls);
    const hasGrant = userId => ownGrants.some(grant => grant.session_key === entry.session_key && grant.recipient_id === userId);

    function renderControls() {
      controls.replaceChildren();
      const current = recipients.filter(member => hasGrant(member.user_id));
      controls.append(node("p", current.length ? "Freigegeben für " + current.map(firstName).join(", ") : "Nur für dich sichtbar.", "mini"));
      for (const member of current) {
        controls.append(action("Freigabe für " + firstName(member) + " widerrufen", "soft", () => confirmChange(member, false)));
      }
      const available = recipients.filter(member => !hasGrant(member.user_id));
      if (!available.length) return;
      const row = node("div", undefined, "sharing-choice");
      const picker = node("select", undefined, "history-picker");
      picker.setAttribute("aria-label", "Empfänger für diese Einheit wählen");
      options(picker, [["", "Empfänger wählen"], ...available.map(member => [member.user_id, firstName(member)])], "");
      const review = action("Freigabe prüfen", "soft", () => {
        const member = available.find(item => item.user_id === picker.value);
        if (member) confirmChange(member, true);
      });
      review.disabled = true;
      picker.addEventListener("change", () => { review.disabled = !picker.value; });
      row.append(picker, review);
      controls.append(row);
    }

    function confirmChange(member, sharing) {
      if (saving || entry.status !== "completed") return;
      controls.replaceChildren();
      const recipient = firstName(member);
      const prompt = sharing
        ? recipient + " erhält Lesezugriff auf diese gespeicherte Einheit. Sichtbar sind dein Vorname, der Abschlusszeitpunkt, der Titel, die Übungen und die Satzwerte wie Gewicht, Wiederholungen und Dauer."
        : "Der Zugriff von " + recipient + " auf diese Einheit endet mit dem Widerruf.";
      controls.append(node("strong", labelFor(entry)), node("p", prompt));
      const feedback = node("p", undefined, "mini");
      feedback.setAttribute("role", "status");
      const buttons = node("div", undefined, "sharing-choice");
      const cancel = action("Abbrechen", "soft", () => { if (!saving) renderControls(); });
      const confirm = action(sharing ? "Für " + recipient + " freigeben" : "Für " + recipient + " widerrufen", "confirm", async () => {
        if (saving || !dialogContains(root)) return;
        saving = true;
        confirm.disabled = true;
        cancel.disabled = true;
        feedback.textContent = "Wird gespeichert …";
        try {
          if (sharing) await onShare(entry.session_key, member.user_id);
          else await onRevoke(entry.session_key, member.user_id);
        } catch (error) {
          if (dialogContains(controls)) {
            feedback.textContent = error?.status === 403
              ? "Für diese Änderung fehlt die Berechtigung."
              : "Die Änderung ist nicht bestätigt. Öffne den Verlauf erneut, um den Freigabestand zu prüfen.";
            cancel.disabled = false;
          }
          saving = false;
          return;
        }
        if (!dialogContains(root)) { saving = false; return; }
        if (sharing) ownGrants.push({owner_id: owner, session_key: entry.session_key, recipient_id: member.user_id});
        else {
          const index = ownGrants.findIndex(g => g.session_key === entry.session_key && g.recipient_id === member.user_id);
          if (index >= 0) ownGrants.splice(index, 1);
        }
        renderControls();
        feedback.textContent = sharing ? "Freigabe bestätigt." : "Freigabe widerrufen.";
        controls.append(feedback);
        try { await onRefresh?.(); }
        catch {
          if (dialogContains(controls)) feedback.textContent += " Der aktuelle Verlauf konnte nicht neu geladen werden.";
        } finally { saving = false; }
      });
      buttons.append(cancel, confirm);
      controls.append(buttons, feedback);
      cancel.focus();
    }

    renderControls();
  }
}
