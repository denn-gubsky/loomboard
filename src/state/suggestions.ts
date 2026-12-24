import { useSyncExternalStore } from "react";

// Whether the chats show suggested next messages (loomcycle RFC IS): one
// choice for the whole app, on unless turned off, kept in localStorage. The
// sidebar sets it and every <Chat> the app mounts reads it, so it is a small
// store rather than state of either.

const KEY = "loomboard.suggestions";

export function loadSuggestions(): boolean {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

let current = loadSuggestions();
const listeners = new Set<() => void>();

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setSuggestions(on: boolean): void {
  current = on;
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    // storage blocked: the choice lasts for this session only
  }
  listeners.forEach((fn) => fn());
}

export function useSuggestions(): boolean {
  return useSyncExternalStore(subscribe, () => current);
}
