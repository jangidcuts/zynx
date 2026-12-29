import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";

const TOKEN_KEY = "viralclip_jwt";
const SERVER_KEY = "viralclip_server_url";
const DEFAULT_CLOUD_SERVER = "https://zynx-ai-jvnm.onrender.com";

export function isNativeApp() {
  return Capacitor.isNativePlatform();
}

export function getServerUrl() {
  const saved = localStorage.getItem(SERVER_KEY);
  if (saved) return saved.replace(/\/+$/, "");
  if (typeof window !== "undefined" && !isNativeApp()) {
    return window.location.origin.replace(/\/+$/, "");
  }
  return DEFAULT_CLOUD_SERVER;
}

export function setServerUrl(url) {
  const clean = (url || "").trim().replace(/\/+$/, "");
  if (clean) localStorage.setItem(SERVER_KEY, clean);
  else localStorage.removeItem(SERVER_KEY);
}

export function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setAuthToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function fullMediaUrl(relativePath) {
  if (!relativePath) return "";
  if (relativePath.startsWith("http")) return relativePath;
  return `${getServerUrl()}${relativePath}`;
}

function _errorText(data, status) {
  const d = data && data.detail;
  if (Array.isArray(d)) {
    const msgs = d.map((x) => (x && x.msg) || "").filter(Boolean);
    if (msgs.length) return msgs.join(", ");
  }
  if (typeof d === "string" && d.trim() && !d.trim().startsWith("<")) return d;
  if (data && typeof data.message === "string" && data.message) return data.message;
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 413) return "This file is too large for the server.";
  if (status >= 500) return "The server had a problem. Please try again in a moment.";
  return `Request failed (${status})`;
}

const DEFAULT_TIMEOUT_MS = 45000;

async function _fetchWithTimeout(url, init, timeoutMs) {
  if (!timeoutMs) return fetch(url, init);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function apiFetch(path, options = {}) {
  const base = getServerUrl();
  if (!base) {
    throw new Error("Server URL is not set. Tap 'Server URL' and paste your backend link.");
  }
  const token = getAuthToken();
  const headers = { ...(options.headers || {}) };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  // Uploads (FormData) can take minutes on mobile data, so they get no client timeout.
  const isUpload = options.body instanceof FormData;
  const timeoutMs = options.timeoutMs ?? (isUpload ? 0 : DEFAULT_TIMEOUT_MS);
  const init = { ...options, headers };
  delete init.timeoutMs;

  const WAKING = "Server is waking up or unreachable. Please wait 10 seconds and try again.";
  const attempt = () => _fetchWithTimeout(`${base}${path}`, init, timeoutMs);

  let resp;
  try {
    resp = await attempt();
    // Render free tier answers 502/503 while it wakes up: wait and retry once (GET-safe and POST alike)
    if ([502, 503, 504].includes(resp.status)) {
      await new Promise((r) => setTimeout(r, 4000));
      resp = await attempt();
    }
  } catch (networkErr) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      resp = await attempt();
    } catch {
      throw new Error(WAKING);
    }
  }

  const text = await resp.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { detail: "" };
  }

  if (!resp.ok) {
    const err = new Error(_errorText(data, resp.status));
    err.status = resp.status;
    throw err;
  }
  return data;
}

export async function openExternalAuthUrl(url) {
  if (isNativeApp()) {
    await Browser.open({ url, presentationStyle: "popover" });
  } else {
    window.location.href = url;
  }
}
