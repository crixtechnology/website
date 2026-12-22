// ============================================================
// ADMIN API LAYER
// The admin panel is deployed on its own (separate from the public site), so
// this only carries the calls the panel makes. Set REACT_APP_API_URL to the
// backend's /api URL (see .env.example). The backend's CLIENT_ORIGIN must list
// this panel's own address, or the browser blocks every request.
// ============================================================

const API = process.env.REACT_APP_API_URL || "";
// One unified login for everyone (student or admin — role comes back in the
// user object / JWT payload). Same token key is used for every authFetch
// call below, admin or student.
const TOKEN_KEY = "crix_token";
const USER_KEY = "crix_user";
// Timestamp (ms) of the user's last interaction — read by useIdleLogout to
// auto-sign-out after a period of inactivity. Kept in the same per-tab
// storage as the session so it can't outlive it.
const LAST_ACTIVITY_KEY = "crix_last_activity";

// The login session lives in sessionStorage, not localStorage: it is
// per-tab and cleared automatically when the tab/window closes, so a shared
// or public computer doesn't keep someone signed in. `store` degrades to an
// in-memory shim if sessionStorage is unavailable (private mode, disabled
// storage) so nothing here ever throws.
const store = (() => {
  try {
    const s = window.sessionStorage;
    const probe = "__crix_probe__";
    s.setItem(probe, "1");
    s.removeItem(probe);
    return s;
  } catch (e) {
    const mem = new Map();
    return {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
      removeItem: (k) => mem.delete(k),
    };
  }
})();

// One-time move of any pre-existing session out of localStorage (where it
// used to live) into sessionStorage, so this change doesn't sign everyone
// out on deploy. Safe to leave in place; it no-ops once localStorage is clear.
(function migrateLegacyLocalStorageSession() {
  try {
    const legacyToken = window.localStorage.getItem(TOKEN_KEY);
    const legacyUser = window.localStorage.getItem(USER_KEY);
    if (legacyToken && !store.getItem(TOKEN_KEY)) store.setItem(TOKEN_KEY, legacyToken);
    if (legacyUser && !store.getItem(USER_KEY)) store.setItem(USER_KEY, legacyUser);
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(USER_KEY);
  } catch (e) {
    /* localStorage blocked — nothing to migrate */
  }
})();

export function getAdminToken() {
  return store.getItem(TOKEN_KEY);
}
export function setAdminToken(token) {
  if (token) store.setItem(TOKEN_KEY, token);
  else store.removeItem(TOKEN_KEY);
}
export function getStoredUser() {
  try {
    const raw = store.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}
export function setStoredUser(user) {
  if (user) store.setItem(USER_KEY, JSON.stringify(user));
  else store.removeItem(USER_KEY);
}

// ---- Inactivity tracking (see hooks/useIdleLogout.js) ----
export function getLastActivity() {
  const raw = store.getItem(LAST_ACTIVITY_KEY);
  const ts = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(ts) ? ts : null;
}
export function setLastActivity(ts = Date.now()) {
  store.setItem(LAST_ACTIVITY_KEY, String(ts));
}

// Event name the auth-data layer fires whenever the stored session is
// dropped (explicit logout, or a 401 from any authFetch below).
// UserContext listens for it so React state can't stay "logged in" after
// the token is already gone from storage.
export const AUTH_CLEARED_EVENT = "crix:auth-cleared";

export function adminLogout() {
  setAdminToken(null);
  setStoredUser(null);
  store.removeItem(LAST_ACTIVITY_KEY);
  try {
    window.dispatchEvent(new Event(AUTH_CLEARED_EVENT));
  } catch (e) {
    /* non-browser env — nothing listening anyway */
  }
}

async function authFetch(path, options = {}) {
  const token = getAdminToken();
  return fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
}

// ---------- admin: the Apply / Inquire-to-enroll inbox ----------
export async function adminGetApplications(q, type) {
  try {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (type) params.set("type", type);
    const qs = params.toString();
    const res = await authFetch(`/admin/applications${qs ? `?${qs}` : ""}`);
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not load applications" };
  }
}

export async function adminUpdateApplication(id, patch) {
  try {
    const res = await authFetch(`/admin/applications/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not update application" };
  }
}

export async function adminDeleteApplication(id) {
  try {
    const res = await authFetch(`/admin/applications/${id}`, { method: "DELETE" });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not delete application" };
  }
}

export async function login(email, password) {
  if (!API) return { ok: false, error: "Backend not configured yet." };
  try {
    const res = await fetch(`${API}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (data.ok && data.token) { setAdminToken(data.token); setStoredUser(data.user); }
    return data;
  } catch (e) {
    return { ok: false, error: "Could not log in right now." };
  }
}

// Tells the server to free up this account's single-device-login slot
// immediately, instead of leaving it to expire on its own after 30 minutes
// idle (Backend/src/utils/sessionPolicy.js). Best-effort: called right
// before the local session is torn down either way (see UserContext's
// logout), so a network hiccup here never blocks logging out on this
// device — it just means the slot takes the usual idle timeout to free up
// instead of freeing immediately.
export async function logoutSession() {
  try {
    await authFetch("/auth/logout", { method: "POST" });
  } catch (e) {
    /* best-effort — local logout proceeds regardless */
  }
}

export async function fetchMe() {
  try {
    const res = await authFetch("/auth/me");
    if (res.status === 401) { adminLogout(); return { ok: false }; }
    const data = await res.json();
    if (data.ok && data.user) setStoredUser(data.user);
    return data;
  } catch (e) {
    return { ok: false };
  }
}

// ---------- Admin: course videos ----------
export async function adminGetVideos(courseId) {
  try {
    const qs = courseId ? `?courseId=${courseId}` : "";
    const res = await authFetch(`/admin/videos${qs}`);
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not load videos" };
  }
}

export async function adminUpdateVideo(id, patch) {
  try {
    const res = await authFetch(`/admin/videos/${id}`, { method: "PUT", body: JSON.stringify(patch) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not update video" };
  }
}

// Default: take the video off the site only (the file stays in Backblaze).
// { deleteFile: true } also permanently deletes the file from Backblaze.
export async function adminDeleteVideo(id, { deleteFile = false } = {}) {
  try {
    const res = await authFetch(`/admin/videos/${id}${deleteFile ? "?deleteFile=true" : ""}`, { method: "DELETE" });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not delete video" };
  }
}

// ---------- Admin: courses & internships CRUD ----------
export async function adminGetCourses(type) {
  try {
    const res = await authFetch(`/admin/courses${type ? `?type=${type}` : ""}`);
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not load courses" };
  }
}

export async function adminCreateCourse(course) {
  try {
    const res = await authFetch("/admin/courses", { method: "POST", body: JSON.stringify(course) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not create course" };
  }
}

export async function adminUpdateCourse(id, course) {
  try {
    const res = await authFetch(`/admin/courses/${id}`, { method: "PUT", body: JSON.stringify(course) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not update course" };
  }
}

export async function adminDeleteCourse(id) {
  try {
    const res = await authFetch(`/admin/courses/${id}`, { method: "DELETE" });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not delete course" };
  }
}

// ---------- Admin: lectures (schedule + recording links) CRUD ----------
export async function adminGetLectures(courseId) {
  try {
    const qs = courseId ? `?courseId=${courseId}` : "";
    const res = await authFetch(`/admin/lectures${qs}`);
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not load lectures" };
  }
}

export async function adminCreateLecture(lecture) {
  try {
    const res = await authFetch("/admin/lectures", { method: "POST", body: JSON.stringify(lecture) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not create lecture" };
  }
}

export async function adminUpdateLecture(id, lecture) {
  try {
    const res = await authFetch(`/admin/lectures/${id}`, { method: "PUT", body: JSON.stringify(lecture) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not update lecture" };
  }
}

export async function adminDeleteLecture(id) {
  try {
    const res = await authFetch(`/admin/lectures/${id}`, { method: "DELETE" });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not delete lecture" };
  }
}

// Small helper for admin calls: "authFetch, drop the session on a 401, read
// the JSON, turn a failure into { ok:false, error }".
async function adminCall(path, options, fallbackError) {
  try {
    const res = await authFetch(path, options);
    if (res.status === 401) adminLogout();
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.error || fallbackError };
    return data;
  } catch (e) {
    return { ok: false, error: fallbackError };
  }
}


// ---------- Admin: students/subscriptions (full CRUD) ----------
// A "subscription" is an Enrollment — grant gives a user access to a course
// with no payment involved (same record a real purchase creates), edit
// changes its start/end (validity) dates, remove revokes access immediately.
export async function adminGetEnrollments(q) {
  try {
    const res = await authFetch(`/admin/enrollments${q ? `?q=${encodeURIComponent(q)}` : ""}`);
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not load subscriptions" };
  }
}

export async function adminGrantSubscription(payload) {
  try {
    const res = await authFetch("/admin/enrollments", { method: "POST", body: JSON.stringify(payload) });
    if (res.status === 401) adminLogout();
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.error || "Could not grant subscription" };
    return data;
  } catch (e) {
    return { ok: false, error: "Could not grant subscription" };
  }
}

export async function adminUpdateSubscription(id, patch) {
  try {
    const res = await authFetch(`/admin/enrollments/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
    if (res.status === 401) adminLogout();
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.error || "Could not update subscription" };
    return data;
  } catch (e) {
    return { ok: false, error: "Could not update subscription" };
  }
}

export async function adminRemoveSubscription(id) {
  try {
    const res = await authFetch(`/admin/enrollments/${id}`, { method: "DELETE" });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not remove subscription" };
  }
}

// ---------- Admin: users (search + full CRUD) ----------
export async function adminGetUsers(q) {
  try {
    const res = await authFetch(`/admin/users${q ? `?q=${encodeURIComponent(q)}` : ""}`);
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not load users" };
  }
}

export async function adminGetUser(id) {
  try {
    const res = await authFetch(`/admin/users/${id}`);
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not load user" };
  }
}

export async function adminUpdateUser(id, patch) {
  try {
    const res = await authFetch(`/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
    if (res.status === 401) adminLogout();
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.error || "Could not update user" };
    return data;
  } catch (e) {
    return { ok: false, error: "Could not update user" };
  }
}

// Gives a student a new temporary password (returned once) and asks them to
// choose their own at the next login — for when the reset email can't arrive.
export async function adminResetUserPassword(id) {
  try {
    const res = await authFetch(`/admin/users/${id}/reset-password`, { method: "POST" });
    if (res.status === 401) adminLogout();
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.error || "Could not reset the password" };
    return data;
  } catch (e) {
    return { ok: false, error: "Could not reset the password" };
  }
}

// Adds (positive) or takes away (negative) whole rupees of wallet credit.
// Resolves with the student's updated wallet: { ok, wallet }.
export async function adminAdjustWallet(id, rupees, note) {
  try {
    const res = await authFetch(`/admin/users/${id}/wallet`, { method: "POST", body: JSON.stringify({ rupees, ...(note ? { note } : {}) }) });
    if (res.status === 401) adminLogout();
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.error || "Could not update the wallet" };
    return data;
  } catch (e) {
    return { ok: false, error: "Could not update the wallet" };
  }
}

export async function adminBulkDeleteUsers(ids) {
  try {
    const res = await authFetch("/admin/users/bulk-delete", { method: "POST", body: JSON.stringify({ ids }) });
    if (res.status === 401) adminLogout();
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.error || "Could not delete the accounts" };
    return data;
  } catch (e) {
    return { ok: false, error: "Could not delete the accounts" };
  }
}

export async function adminBulkCreditUsers(ids, rupees, note) {
  try {
    const res = await authFetch("/admin/users/bulk-credit", { method: "POST", body: JSON.stringify({ ids, rupees, ...(note ? { note } : {}) }) });
    if (res.status === 401) adminLogout();
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.error || "Could not add the credit" };
    return data;
  } catch (e) {
    return { ok: false, error: "Could not add the credit" };
  }
}

export async function adminDeleteUser(id) {
  try {
    const res = await authFetch(`/admin/users/${id}`, { method: "DELETE" });
    if (res.status === 401) adminLogout();
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data.error || "Could not delete user" };
    return data;
  } catch (e) {
    return { ok: false, error: "Could not delete user" };
  }
}

// ---------- Admin: contact form inbox ----------
export async function adminGetContacts(q) {
  try {
    const res = await authFetch(`/admin/contacts${q ? `?q=${encodeURIComponent(q)}` : ""}`);
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not load messages" };
  }
}

export async function adminUpdateContact(id, patch) {
  try {
    const res = await authFetch(`/admin/contacts/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not update message" };
  }
}

export async function adminDeleteContact(id) {
  try {
    const res = await authFetch(`/admin/contacts/${id}`, { method: "DELETE" });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not delete message" };
  }
}

// ---------- Admin: help bot questions it couldn't answer ----------
export async function adminGetBotQuestions({ status = "open", q = "" } = {}) {
  try {
    const params = new URLSearchParams({ status });
    if (q) params.set("q", q);
    const res = await authFetch(`/admin/bot-questions?${params}`);
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not load the questions" };
  }
}

export async function adminUpdateBotQuestion(id, handled) {
  try {
    const res = await authFetch(`/admin/bot-questions/${id}`, { method: "PATCH", body: JSON.stringify({ handled }) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not update the question" };
  }
}

// Teach the help agent an answer to a question (existing id), or to a new question.
export async function adminAnswerBotQuestion(id, answer) {
  try {
    const res = await authFetch(`/admin/bot-questions/${id}/answer`, { method: "PUT", body: JSON.stringify(answer) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not save the answer" };
  }
}

export async function adminAddBotAnswer(answer) {
  try {
    const res = await authFetch("/admin/bot-questions", { method: "POST", body: JSON.stringify(answer) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not save the answer" };
  }
}

export async function adminRemoveBotAnswer(id) {
  try {
    const res = await authFetch(`/admin/bot-questions/${id}/answer`, { method: "DELETE" });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not remove the answer" };
  }
}

export async function adminDeleteBotQuestion(id) {
  try {
    const res = await authFetch(`/admin/bot-questions/${id}`, { method: "DELETE" });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not delete the question" };
  }
}

export async function adminGetServices(q) {
  try {
    const res = await authFetch(`/admin/services${q ? `?q=${encodeURIComponent(q)}` : ""}`);
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not load services" };
  }
}

export async function adminCreateService(service) {
  try {
    const res = await authFetch("/admin/services", { method: "POST", body: JSON.stringify(service) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not create service" };
  }
}

export async function adminUpdateService(id, service) {
  try {
    const res = await authFetch(`/admin/services/${id}`, { method: "PUT", body: JSON.stringify(service) });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not update service" };
  }
}

export async function adminDeleteService(id) {
  try {
    const res = await authFetch(`/admin/services/${id}`, { method: "DELETE" });
    if (res.status === 401) adminLogout();
    return await res.json();
  } catch (e) {
    return { ok: false, error: "Could not delete service" };
  }
}

// ---------- Payment requests (admin asks a student to pay for a course/internship) ----------
// Separate from the normal checkout above: its own order + verify endpoints.
async function jsonOr(res, fallback) {
  if (res.status === 401) adminLogout();
  const data = await res.json();
  if (!res.ok) return { ok: false, error: data.error || fallback };
  return data;
}

export async function adminGetPaymentRequests({ q, status } = {}) {
  try {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status) params.set("status", status);
    const qs = params.toString();
    return await jsonOr(await authFetch(`/admin/payment-requests${qs ? `?${qs}` : ""}`), "Could not load payment requests");
  } catch (e) {
    return { ok: false, error: "Could not load payment requests" };
  }
}

export async function adminCreatePaymentRequest(payload) {
  try {
    return await jsonOr(await authFetch("/admin/payment-requests", { method: "POST", body: JSON.stringify(payload) }), "Could not send the request");
  } catch (e) {
    return { ok: false, error: "Could not send the request" };
  }
}

export async function adminCancelPaymentRequest(id) {
  try {
    return await jsonOr(await authFetch(`/admin/payment-requests/${id}/cancel`, { method: "POST" }), "Could not cancel the request");
  } catch (e) {
    return { ok: false, error: "Could not cancel the request" };
  }
}

// ---------- Careers: job openings, question bank, applicants, settings ----------
const qs = (params) => {
  const p = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => { if (v) p.set(k, v); });
  const s = p.toString();
  return s ? `?${s}` : "";
};
const jsonBody = (method, body) => ({ method, body: JSON.stringify(body) });

export const adminGetJobOpenings = () => adminCall("/admin/job-openings", {}, "Could not load the job openings");
export const adminCreateJobOpening = (payload) => adminCall("/admin/job-openings", jsonBody("POST", payload), "Could not create the opening");
export const adminUpdateJobOpening = (id, patch) => adminCall(`/admin/job-openings/${id}`, jsonBody("PUT", patch), "Could not save the opening");
export const adminDeleteJobOpening = (id) => adminCall(`/admin/job-openings/${id}`, { method: "DELETE" }, "Could not delete the opening");

export const adminGetTestQuestions = (filters) => adminCall(`/admin/test-questions${qs(filters)}`, {}, "Could not load the question bank");
export const adminCreateTestQuestion = (payload) => adminCall("/admin/test-questions", jsonBody("POST", payload), "Could not add the question");
export const adminUpdateTestQuestion = (id, patch) => adminCall(`/admin/test-questions/${id}`, jsonBody("PUT", patch), "Could not save the question");
export const adminDeleteTestQuestion = (id) => adminCall(`/admin/test-questions/${id}`, { method: "DELETE" }, "Could not delete the question");
// `file` is the Excel (.xlsx) or CSV file itself. Answers { ok, created, errors: [{ row, error }] }.
export const adminImportTestQuestions = (file) =>
  adminCall("/admin/test-questions/import", { method: "POST", body: file, headers: { "Content-Type": "application/octet-stream" } }, "Could not upload the file");

export const adminGetJobApplications = (filters) => adminCall(`/admin/job-applications${qs(filters)}`, {}, "Could not load the applicants");
export const adminGetJobApplication = (id) => adminCall(`/admin/job-applications/${id}`, {}, "Could not load this applicant");
// action: "shortlist" | "not_shortlist" | "schedule_interview" | "select" | "reject"
export const adminSetJobApplicationStatus = (id, payload) => adminCall(`/admin/job-applications/${id}/status`, jsonBody("POST", payload), "Could not update the application");
// One decision for many applications. action: "shortlist" | "select" | "reject"; at most 25 ids per call.
// Answers { ok, done: [{ _id, status }], skipped: [{ _id, status }] }.
export const adminBulkJobApplicationStatus = (ids, action, extra = {}) => adminCall("/admin/job-applications/bulk-status", jsonBody("POST", { ids, action, ...extra }), "Could not update the applications");
export const adminBulkDeleteJobApplications = (ids) => adminCall("/admin/job-applications/bulk-delete", jsonBody("POST", { ids }), "Could not delete the applications");
export const adminAllowRetest = (id) => adminCall(`/admin/job-applications/${id}/retest`, jsonBody("POST", {}), "Could not reset the test");
// Gives test access on a waiting application, or (adminGiveTestAccess) directly to a student for a role.
export const adminGrantTestAccess = (id) => adminCall(`/admin/job-applications/${id}/grant-test`, jsonBody("POST", {}), "Could not give test access");
export const adminGiveTestAccess = (payload) => adminCall("/admin/job-applications", jsonBody("POST", payload), "Could not give test access");
// Takes test access back from a test not started yet; it can be given again later.
export const adminRevokeTestAccess = (id) => adminCall(`/admin/job-applications/${id}/revoke-test`, jsonBody("POST", {}), "Could not take test access back");

// Admin → Import students. `options`: { commit, grantNow, mustChangePassword, domains: { <domain key>: <role id> | "" } }.
// commit false only checks the file; nothing is saved.
export const adminImportStudents = (file, options) =>
  adminCall(`/admin/students/import${qs({ options: JSON.stringify(options) })}`, { method: "POST", body: file, headers: { "Content-Type": "application/octet-stream" } }, "Could not upload the file");

export const adminGetCareerSettings = () => adminCall("/admin/careers/settings", {}, "Could not load the careers settings");
export const adminUpdateCareerSettings = (settings) => adminCall("/admin/careers/settings", jsonBody("PUT", settings), "Could not save the careers settings");
// Saves, reads back and deletes a test file where CVs and webcam photos are kept.
export const adminCheckStorage = () => adminCall("/admin/careers/storage-check", {}, "Could not run the storage check");
// Refer & Earn: UPI withdrawal requests and the earnings behind them.
export const adminGetReferralPayouts = (status) => adminCall(`/admin/referral-payouts${qs({ status })}`, {}, "Could not load the payout requests");
// body: { action: "paid", reference } or { action: "rejected", note }
export const adminSettleReferralPayout = (id, body) => adminCall(`/admin/referral-payouts/${id}`, jsonBody("POST", body), "Could not save");
export const adminGetReferralEarnings = () => adminCall("/admin/referral-earnings", {}, "Could not load the referral earnings");
export const adminCancelReferralEarning = (id, reason) => adminCall(`/admin/referral-earnings/${id}/cancel`, jsonBody("POST", { reason }), "Could not cancel it");
export const adminGetWallets = (q) => adminCall(`/admin/wallets${qs({ q })}`, {}, "Could not load the wallet balances");

// A file from the API (the Excel export, a webcam snapshot): these need the
// login token, so they can't be plain links. Answers { ok, blob, filename }.
async function adminFile(path, fallbackError) {
  try {
    const res = await authFetch(path);
    if (res.status === 401) adminLogout();
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data.error || fallbackError };
    }
    const named = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "");
    return { ok: true, blob: await res.blob(), filename: named ? named[1] : "" };
  } catch (e) {
    return { ok: false, error: fallbackError };
  }
}
export const adminExportJobApplications = (filters) => adminFile(`/admin/job-applications/export${qs(filters)}`, "Could not export the applicants");
export const adminGetTestSnapshot = (id) => adminFile(`/admin/test-snapshots/${id}`, "Could not load this snapshot");
export const adminGetApplicationCv = (id) => adminFile(`/admin/job-applications/${id}/cv`, "Could not load this CV");


// ---------- Letters & certificates (offer letters, completion certificates) ----------
export const adminGetDocuments = (filters) => adminCall(`/admin/documents${qs(filters)}`, {}, "Could not load the documents");
export const adminIssueDocument = (payload) => adminCall("/admin/documents", jsonBody("POST", payload), "Could not issue the document");
// The certificate for an offer letter's intern. payload: { keyAreas, issueDate, endDate }
// The Letter of Recommendation for a certificate issued without one. payload: { issueDate, keyAreas, templateId, sendEmail }
export const adminIssueLorFor = (certificateId, payload) => adminCall(`/admin/documents/${certificateId}/lor`, jsonBody("POST", payload), "Could not issue the Letter of Recommendation");
export const adminIssueCertificateFor = (offerId, payload) => adminCall(`/admin/documents/${offerId}/certificate`, jsonBody("POST", payload), "Could not issue the certificate");
// (Re)send a document to its student by email, with signature and stamp.
export const adminEmailDocument = (id) => adminCall(`/admin/documents/${id}/email`, jsonBody("POST", {}), "Could not send the email");
export const adminRevokeDocument = (id, reason) => adminCall(`/admin/documents/${id}/revoke`, jsonBody("POST", { reason }), "Could not revoke it");
export const adminRestoreDocument = (id) => adminCall(`/admin/documents/${id}/restore`, jsonBody("POST", {}), "Could not restore it");
// `options`: { type, commit, issueDate, mode, from, to }. commit false only checks the file.
export const adminBulkDocuments = (file, options) =>
  adminCall(`/admin/documents/bulk${qs({ options: JSON.stringify(options) })}`, { method: "POST", body: file, headers: { "Content-Type": "application/octet-stream" } }, "Could not upload the file");
export const adminGetDocumentSettings = () => adminCall("/admin/documents/settings", {}, "Could not load the settings");
export const adminSaveSignatory = (payload) => adminCall("/admin/documents/settings", jsonBody("PUT", payload), "Could not save");
// which: "signature" | "stamp". image: a data URL.
export const adminSetDocumentImage = (which, image) => adminCall(`/admin/documents/settings/${which}`, jsonBody("PUT", { image }), "Could not save the image");
export const adminRemoveDocumentImage = (which) => adminCall(`/admin/documents/settings/${which}`, { method: "DELETE" }, "Could not remove the image");
export const adminResetDocumentImage = (which) => adminCall(`/admin/documents/settings/${which}/reset`, jsonBody("POST", {}), "Could not restore the image");
// unsigned: the copy without signature and stamp.
export const adminGetDocumentPdf = (id, { unsigned = false } = {}) =>
  adminFile(`/admin/documents/${id}/pdf${unsigned ? "?variant=unsigned" : ""}`, "Could not download the PDF");
// One .zip with every document in both versions (with and without signature and
// stamp), named by student. `which`: { ids } for ticked ones, else the list's
// filters { q, type, status } — {} for all (revoked ones only when asked for).
export async function adminGetDocumentsZip(which = {}) {
  try {
    const res = await authFetch("/admin/documents/zip", { method: "POST", body: JSON.stringify(Array.isArray(which) ? { ids: which } : which) });
    if (res.status === 401) adminLogout();
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data.error || "Could not download the files" };
    }
    const named = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "");
    return { ok: true, blob: await res.blob(), filename: named ? named[1] : "Crix-letters-and-certificates.zip" };
  } catch (e) {
    return { ok: false, error: "Could not download the files" };
  }
}

// Templates: the wording of offer letters and certificates, per domain.
export const adminGetDocTemplates = () => adminCall("/admin/documents/templates", {}, "Could not load the templates");
export const adminSaveDocTemplate = (id, payload) =>
  adminCall(id ? `/admin/documents/templates/${id}` : "/admin/documents/templates", jsonBody(id ? "PUT" : "POST", payload), "Could not save the template");
export const adminDeleteDocTemplate = (id) => adminCall(`/admin/documents/templates/${id}`, { method: "DELETE" }, "Could not delete the template");
// A template filled in with sample details, as a PDF marked "PREVIEW - NOT VALID". Answers { ok, blob }.
export async function adminPreviewDocTemplate(payload) {
  try {
    const res = await authFetch("/admin/documents/templates/preview", { method: "POST", body: JSON.stringify(payload) });
    if (res.status === 401) adminLogout();
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data.error || "Could not make the preview" };
    }
    return { ok: true, blob: await res.blob() };
  } catch (e) {
    return { ok: false, error: "Could not make the preview" };
  }
}
