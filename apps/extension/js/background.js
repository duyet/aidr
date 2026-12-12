import { prefetchDigest } from "./api.js";
import { uiLang } from "./i18n.js";
import { loadSettings } from "./settings.js";

export const PREFETCH_ALARM = "aidr-prefetch";
export const PREFETCH_PERIOD_MIN = 30;

export async function prefetchForSettings() {
  const settings = await loadSettings();
  try {
    return await prefetchDigest(settings.apiBase, uiLang(settings));
  } catch {
    return false;
  }
}

export function ensurePrefetchAlarm(alarms = globalThis.chrome?.alarms) {
  alarms?.create(PREFETCH_ALARM, {
    delayInMinutes: 1,
    periodInMinutes: PREFETCH_PERIOD_MIN,
  });
}

const runtime = globalThis.chrome?.runtime;
if (runtime?.onInstalled) {
  runtime.onInstalled.addListener(() => ensurePrefetchAlarm());
  runtime.onStartup.addListener(() => ensurePrefetchAlarm());
  globalThis.chrome.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === PREFETCH_ALARM) void prefetchForSettings();
  });
}
