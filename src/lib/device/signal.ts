const STORAGE_KEY = "auric.device.v1";
const COOKIE = "auric_dk";

function readCookie() {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(/(?:^|; )auric_dk=([^;]*)/);
  return match ? decodeURIComponent(match[1] ?? "") : "";
}

function writeCookie(key: string) {
  if (typeof document === "undefined") return;
  document.cookie = `${COOKIE}=${encodeURIComponent(key)}; path=/; max-age=31536000; samesite=lax`;
}

function validKey(value: string) {
  return /^[a-zA-Z0-9-]{16,80}$/.test(value);
}

export function getDeviceKey() {
  let key = "";
  try {
    key = localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    key = "";
  }
  if (!validKey(key)) key = readCookie();
  if (!validKey(key)) {
    key = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `dk-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }
  try {
    localStorage.setItem(STORAGE_KEY, key);
  } catch {
    /* private mode can block storage; the cookie still ties this browser */
  }
  writeCookie(key);
  return key;
}

async function digest(text: string) {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
  }
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0").repeat(4).slice(0, 32);
}

export async function collectDeviceSignal() {
  const nav = typeof navigator === "undefined" ? null : navigator;
  const screenBits =
    typeof screen === "undefined" ? "" : `${screen.width}x${screen.height}x${screen.colorDepth}`;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  const platform = nav?.platform || "";
  const language = nav?.language || "";
  const touch = nav?.maxTouchPoints || 0;
  const cores = nav?.hardwareConcurrency || 0;
  const memory = nav ? Number((nav as Navigator & { deviceMemory?: number }).deviceMemory || 0) : 0;
  const raw = [nav?.userAgent || "", platform, language, screenBits, timezone, String(touch), String(cores), String(memory)].join("|");
  return {
    deviceKey: getDeviceKey(),
    fingerprint: await digest(raw),
    platform: platform.slice(0, 80),
    screen: screenBits.slice(0, 40),
    timezone: timezone.slice(0, 80),
    language: language.slice(0, 40),
    touchPoints: touch,
  };
}
