// One writer belongs to one signed-in profile and one training session.
export function createSessionWriter({
  sessionKey, version = 0, send, onState = () => {},
  onCommitted = () => {}, onConflict = () => {},
}) {
  if (!sessionKey || typeof send !== "function" || !Number.isSafeInteger(version) || version < 0) {
    throw new TypeError("Ungültige Speicherverbindung.");
  }

  const queue = [];
  let confirmedVersion = version;
  let active = null;
  let timer = null;
  let stopped = false;
  let closing = false;
  let lastError = null;
  let conflict = false;

  function cancelTimer() {
    clearTimeout(timer);
    timer = null;
  }

  function publish(kind, message) {
    if (!stopped) onState({ kind, message });
  }

  async function drain() {
    while (queue.length && !stopped) {
      const entry = queue[0];
      // Reuse the entire request after a lost response. Changing the ID or
      // expected version would make a successful first attempt ambiguous.
      if (!entry.request) {
        entry.request = {
          p_session_key: sessionKey,
          p_status: entry.status,
          p_payload: entry.payload,
          p_expected_version: confirmedVersion,
          p_request_id: crypto.randomUUID(),
        };
      }

      publish("saving", "Wird gespeichert …");
      if (stopped) break;
      let row;
      try {
        const response = await send(entry.request);
        row = Array.isArray(response) ? response[0] : response;
        if (row?.version !== entry.request.p_expected_version + 1) {
          throw new Error("Die Speicherbestätigung ist unvollständig.");
        }
      } catch (error) {
        if (stopped) break;
        lastError = error instanceof Error ? error : new Error("Speichern fehlgeschlagen.");
        conflict = Number(error?.status) === 409 || error?.code === "PT409";
        if (conflict) {
          publish("conflict", "Die Einheit wurde auf einem anderen Gerät geändert. Bitte neu laden.");
          onConflict(lastError);
        } else {
          publish("error", "Noch nicht gespeichert. Bitte erneut versuchen.");
        }
        throw lastError;
      }

      if (stopped) break;
      confirmedVersion = row.version;
      queue.shift();
      onCommitted({ ...row, status: entry.status, payload: entry.payload, version: confirmedVersion });
    }

    if (stopped) throw new Error("Der Speichervorgang wurde beendet.");
    publish("saved", "Gespeichert");
  }

  function flush() {
    cancelTimer();
    if (stopped) return Promise.reject(new Error("Der Speichervorgang wurde beendet."));
    if (lastError) return Promise.reject(lastError);
    if (!active && queue.length) {
      // Assign the promise before invoking callbacks so concurrent flushes
      // always join the same request stream.
      active = Promise.resolve().then(drain).finally(() => { active = null; });
    }
    if (!active) return Promise.resolve();
    return active.then(() => {
      // Input from a completion callback can arrive between drain's last
      // iteration and settlement of the active promise.
      if (queue.length && !stopped) return flush();
    });
  }

  function schedule(delay) {
    cancelTimer();
    timer = setTimeout(() => {
      // Background failures are surfaced through onState. An explicit flush
      // or retry still rejects, so navigation and completion can await it.
      flush().catch(() => {});
    }, delay);
  }

  function enqueue(payload, status = "draft") {
    if (stopped || conflict || closing) return false;
    if (!Array.isArray(payload?.sets) || !["draft", "completed"].includes(status)) {
      throw new TypeError("Ungültige Trainingseinheit.");
    }
    const snapshot = structuredClone(payload);
    const previous = queue.at(-1);
    if (status === "draft" && previous?.status === "draft" && !previous.request) {
      previous.payload = snapshot;
    } else {
      queue.push({ status, payload: snapshot, request: null });
    }
    closing = status === "completed";
    if (!lastError && !active) {
      publish("pending", "Änderungen ausstehend");
      schedule(closing ? 0 : 350);
    }
    return true;
  }

  function retry() {
    if (conflict || stopped) return flush();
    if (!lastError) return flush();
    // Error observers may request a retry before the failed drain settles.
    const settled = active?.catch(() => {}) ?? Promise.resolve();
    return settled.then(() => {
      lastError = null;
      return flush();
    });
  }

  function stop() {
    stopped = true;
    cancelTimer();
    queue.length = 0;
  }

  return { enqueue, flush, retry, stop, currentVersion: () => confirmedVersion };
}
