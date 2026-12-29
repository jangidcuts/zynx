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

  let resp;
  try {
    resp = await fetch(`${base}${path}`, { ...options, headers });
  } catch (networkErr) {
    // Retry once after 2s in case Render free server is waking up
    await new Promise((r) => setTimeout(r, 2000));
    try {
      resp = await fetch(`${base}${path}`, { ...options, headers });
    } catch {
      throw new Error("Server is waking up or unreachable. Please wait 5 seconds and try again.");
    }
  }
  const text = await resp.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { detail: text };
  }

  if (!resp.ok) {
    const err = new Error(data.detail || data.message || `Request failed (${resp.status})`);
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
