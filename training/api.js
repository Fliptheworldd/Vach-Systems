// Supabase Auth and PostgREST for this application. The browser only supplies a
// public project key and the signed-in user's access token; RLS governs access.
class ApiError extends Error {
  constructor(message, status, code = "") {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
  }
}

function isPublicKey(key) {
  if (typeof key !== "string") return false
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true
  try {
    const parts = key.split(".")
    if (parts.length !== 3) return false
    const claims = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")))
    return claims.role === "anon"
  } catch {
    return false
  }
}

function responseError(status, body, operation) {
  const rawCode = body?.code || body?.error_code
  const code = typeof rawCode === "string" && /^[\w-]{1,60}$/.test(rawCode) ? rawCode : ""
  if (operation === "verify" && [400, 401, 403, 422].includes(status)) {
    return new ApiError("Dieser Link ist ungültig oder abgelaufen. Fordere einen neuen Link an.", status, code)
  }
  if (operation === "setPassword" && ["weak_password", "same_password"].includes(code)) {
    return new ApiError("Wähle ein neues, ausreichend starkes Passwort.", status, code)
  }
  if (status === 409 || code === "PT409") {
    return new ApiError("Die Einheit wurde inzwischen geändert. Lade ihren aktuellen Stand.", 409, code)
  }
  if (operation === "signIn" && (status === 400 || status === 401)) {
    return new ApiError("Anmeldung fehlgeschlagen. Prüfe E-Mail-Adresse und Passwort.", status, code)
  }
  if (status === 401) return new ApiError("Bitte melde dich erneut an.", status, code)
  if (status === 403) return new ApiError("Für dieses Profil fehlt die Berechtigung.", status, code)
  if (status === 429) return new ApiError("Zu viele Anfragen. Versuche es in einem Moment erneut.", status, code)
  if (status >= 500) return new ApiError("Der Server ist vorübergehend nicht erreichbar.", status, code)
  return new ApiError("Der Server hat die Anfrage abgelehnt.", status, code)
}

function validSession(value) {
  return value && typeof value.access === "string" && value.access.length > 0
    && typeof value.refresh === "string" && value.refresh.length > 0
    && Number.isFinite(value.expiresAt) && typeof value.userId === "string" && value.userId.length > 0
}

function isSetupType(type) {
  return type === "invite" || type === "recovery"
}

function sessionFromResponse(value) {
  const expiresAt = Number(value?.expires_at) * 1000 || Date.now() + Number(value?.expires_in) * 1000
  const result = {
    access: value?.access_token,
    refresh: value?.refresh_token,
    expiresAt,
    userId: value?.user?.id
  }
  if (!validSession(result)) throw new ApiError("Die Anmeldung wurde unvollständig beantwortet.", 502)
  return result
}

export function createApi(url, key) {
  const project = new URL(url)
  const localDev = project.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(project.hostname)
  if ((project.protocol !== "https:" && !localDev) || project.username || project.password
      || project.pathname !== "/" || project.search || project.hash || !isPublicKey(key)) {
    throw new ApiError("Die öffentliche Projektkonfiguration ist ungültig.", 0)
  }
  const storeKey = "vachsystems-training.auth.v1." + project.origin
  const setupKey = storeKey + ".password-setup"
  let session = null
  let setupType = null
  let generation = 0
  let refreshJob = null

  function store(value, type = setupType) {
    session = value
    setupType = value ? type : null
    try {
      if (setupType) {
        sessionStorage.removeItem(storeKey)
        sessionStorage.setItem(setupKey, JSON.stringify({ type: setupType, session }))
      } else {
        sessionStorage.removeItem(setupKey)
        if (value) sessionStorage.setItem(storeKey, JSON.stringify(value))
        else sessionStorage.removeItem(storeKey)
      }
    } catch {
      // Private browsing may disable storage. The current tab still works in memory.
    }
  }

  try {
    const pending = JSON.parse(sessionStorage.getItem(setupKey))
    const stored = JSON.parse(sessionStorage.getItem(storeKey))
    if (pending && isSetupType(pending.type) && validSession(pending.session)) {
      session = pending.session
      setupType = pending.type
    } else if (!pending && validSession(stored)) session = stored
    else if (pending || stored) store(null)
  } catch {
    store(null)
  }

  function assertGeneration(expected) {
    if (expected !== generation) throw new ApiError("Die Anmeldung hat sich geändert.", 401)
  }

  function clearSession() {
    generation += 1
    refreshJob = null
    store(null)
  }

  async function request(path, { method = "GET", token, body, operation = "data" } = {}) {
    const headers = { apikey: key, Accept: "application/json" }
    if (token) headers.Authorization = "Bearer " + token
    if (body !== undefined) headers["Content-Type"] = "application/json"
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 20000)
    try {
      const response = await fetch(project.origin + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
        signal: controller.signal
      })
      const raw = await response.text()
      let data = null
      if (raw) {
        try { data = JSON.parse(raw) }
        catch { if (response.ok) throw new ApiError("Der Server hat ungültige Daten geliefert.", 502) }
      }
      if (!response.ok) throw responseError(response.status, data, operation)
      return data
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError("Keine Verbindung zum Trainingsserver. Bitte erneut versuchen.", 0)
    } finally {
      clearTimeout(timeout)
    }
  }

  async function refresh(expected) {
    assertGeneration(expected)
    if (!session) throw new ApiError("Bitte melde dich an.", 401)
    if (refreshJob?.generation === expected) return refreshJob.promise
    const prior = session
    const job = {
      generation: expected,
      promise: (async () => {
        let result
        try {
          result = await request("/auth/v1/token?grant_type=refresh_token", {
            method: "POST", operation: "refresh", body: { refresh_token: prior.refresh }
          })
        } catch (error) {
          assertGeneration(expected)
          // A timeout, rate limit or database outage is not an expired session.
          if ([400, 401, 403].includes(error.status)) {
            clearSession()
            throw new ApiError("Die Sitzung ist abgelaufen. Bitte melde dich erneut an.", 401)
          }
          throw error
        }
        assertGeneration(expected)
        const next = sessionFromResponse(result)
        if (next.userId !== prior.userId) {
          clearSession()
          throw new ApiError("Die Sitzung gehört zu einem anderen Konto. Bitte melde dich erneut an.", 401)
        }
        store(next)
      })()
    }
    refreshJob = job
    try { await job.promise }
    finally { if (refreshJob === job) refreshJob = null }
  }

  async function authorized(path, options = {}, expectedPurpose = null) {
    const expected = generation
    if (!session || setupType !== expectedPurpose) throw new ApiError("Bitte melde dich an.", 401)
    if (session.expiresAt < Date.now() + 30000) await refresh(expected)
    assertGeneration(expected)
    const token = session.access
    try {
      const data = await request(path, { ...options, token })
      assertGeneration(expected)
      return data
    } catch (error) {
      assertGeneration(expected)
      if (error.status !== 401) throw error
      // Parallel calls may have rotated the token already.
      if (session.access === token) await refresh(expected)
      assertGeneration(expected)
      const data = await request(path, { ...options, token: session.access })
      assertGeneration(expected)
      return data
    }
  }

  async function signIn(email, password) {
    const expected = ++generation
    const result = await request("/auth/v1/token?grant_type=password", {
      method: "POST", operation: "signIn", body: { email: email.trim(), password }
    })
    assertGeneration(expected)
    const next = sessionFromResponse(result)
    generation += 1
    store(next, null)
    return result.user
  }

  async function resume() {
    if (!session || setupType) return null
    const expected = generation
    let user
    try { user = await authorized("/auth/v1/user") }
    catch (error) {
      if (error.status !== 401) throw error
      // A newer login or logout owns the current state.
      if (generation === expected) clearSession()
      return null
    }
    assertGeneration(expected)
    if (!user?.id || user.id !== session.userId) {
      clearSession()
      return null
    }
    return user
  }

  async function signOut() {
    const token = session?.access
    clearSession()
    if (!token) return
    try { await request("/auth/v1/logout?scope=local", { method: "POST", token }) }
    catch (error) { if (error.status !== 401 && error.status !== 404) throw error }
  }

  async function verifyPasswordLink(type, tokenHash) {
    // A previous login or password link must never become the setup target.
    clearSession()
    if (!isSetupType(type) || typeof tokenHash !== "string" || !tokenHash.trim()) {
      throw new ApiError("Der Link zur Passwortwahl ist ungültig.", 400)
    }
    const expected = generation
    const result = await request("/auth/v1/verify", {
      method: "POST", operation: "verify", body: { type, token_hash: tokenHash }
    })
    assertGeneration(expected)
    store(sessionFromResponse(result), type)
    return result.user
  }

  function pendingPasswordSetup() {
    return setupType
  }

  async function submitSetupPassword(password) {
    const type = setupType
    if (!isSetupType(type) || !session) throw new ApiError("Öffne einen gültigen Link zur Passwortwahl.", 401)
    if (typeof password !== "string" || !password.length) throw new ApiError("Gib ein neues Passwort ein.", 400)
    const expected = generation
    const boundId = session.userId
    function checkSubject(user) {
      assertGeneration(expected)
      if (user?.id !== boundId) {
        clearSession()
        throw new ApiError("Die Sitzung passt nicht zum Passwortlink. Öffne einen neuen Link.", 401)
      }
    }
    // Verify the identity again after a reload and before transmitting the new password.
    checkSubject(await authorized("/auth/v1/user", {}, type))
    const updated = await authorized("/auth/v1/user", {
      method: "PUT", operation: "setPassword", body: { password }
    }, type)
    checkSubject(updated)
    generation += 1
    store(session, null)
    return updated
  }

  function get(path) {
    if (typeof path !== "string") throw new ApiError("Ungültiger Tabellenpfad.", 0)
    const relative = path.replace(/^\/rest\/v1\//, "")
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*(?:\?[^#\s]*)?$/.test(relative)) {
      throw new ApiError("Ungültiger Tabellenpfad.", 0)
    }
    return authorized("/rest/v1/" + relative)
  }

  function saveSession(args) {
    return rpc("save_training_session", args)
  }

  function rpc(name, args) {
    return authorized("/rest/v1/rpc/" + name, { method: "POST", body: args })
  }

  function skippedDays(uid) {
    return get("training_skipped_days?select=user_id,session_key,skipped_at&user_id=eq." + encodeURIComponent(uid))
  }
  function markSkipped(key, enabled, version) {
    return rpc("set_training_day_skipped", {p_session_key:key, p_skipped:enabled, p_expected_version:version})
  }
  function sentGrants(uid) {
    return get("training_session_shares?select=owner_id,session_key,recipient_id&owner_id=eq." + encodeURIComponent(uid))
  }
  function shareSession(key, recipient, enabled) {
    return rpc("set_training_session_share", {p_session_key:key, p_recipient_id:recipient, p_shared:enabled})
  }
  function receivedSessions() {
    return rpc("get_received_training_sessions", {})
  }
  function teamSummary() {
    return rpc("get_training_team_summary", {})
  }
  function myPlan() {
    return rpc("get_my_training_plan", {})
  }
  return {signIn, resume, signOut, get, saveSession, verifyPasswordLink, pendingPasswordSetup,
    submitSetupPassword, skippedDays, markSkipped, sentGrants, shareSession, receivedSessions, teamSummary, myPlan}
}
