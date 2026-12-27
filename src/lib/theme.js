// Dark mode: off unless someone turns it on from the Account screen. Saved on this device.
// index.html also reads KEY, before the app loads, so a dark-mode phone never flashes white.
import { SystemBars } from "@capacitor/core";
import { isNativeApp } from "../config.js";

const KEY = "medcheck.theme";

export function isDarkMode() {
  return document.documentElement.dataset.theme === "dark";
}

export function applyDarkMode(on) {
  if (on) document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
  // In the phone apps, keep the clock and battery readable over the dark header.
  if (isNativeApp()) SystemBars.setStyle({ style: on ? "DARK" : "DEFAULT" }).catch(() => {});
}

export function setDarkMode(on) {
  try {
    localStorage.setItem(KEY, on ? "dark" : "light");
  } catch {
    // Private browsing: it still applies until the app closes.
  }
  applyDarkMode(on);
}
