// Text size: Default, Large or Larger. Saved on this device and applied to everything below the
// app's header, so people who need bigger text can read every screen. The app's sizes are in
// pixels, which the phone's own text-size setting doesn't change inside the app, so this does it.
const KEY = "medcheck.textSize";

export const TEXT_SIZES = [
  { id: "default", label: "Default", scale: 1 },
  { id: "large", label: "Large", scale: 1.15 },
  { id: "larger", label: "Larger", scale: 1.3 },
];

export function getTextSize() {
  try {
    const saved = localStorage.getItem(KEY);
    return TEXT_SIZES.some((s) => s.id === saved) ? saved : "default";
  } catch {
    return "default";
  }
}

export function applyTextSize(id = getTextSize()) {
  const size = TEXT_SIZES.find((s) => s.id === id) || TEXT_SIZES[0];
  if (typeof document !== "undefined") document.documentElement.style.setProperty("--text-scale", String(size.scale));
  return size;
}

export function setTextSize(id) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Private browsing: it still applies until the app closes.
  }
  return applyTextSize(id);
}
