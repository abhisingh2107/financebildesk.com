import { toast } from "sonner";

let audioCtx: AudioContext | null = null;
let unlocked = false;
let lastPlayedAt = 0;
const seenIds = new Set<string>();

export function unlockNotificationAudio() {
  if (typeof window === "undefined") return;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") void audioCtx.resume();
    unlocked = true;
  } catch {
    /* ignore audio init errors */
  }
}

export function playThreeNoteAlert() {
  if (typeof window === "undefined" || !unlocked || !audioCtx) return;
  const nowMs = Date.now();
  if (nowMs - lastPlayedAt < 1200) return; // prevent overlapping/excessive replay
  lastPlayedAt = nowMs;
  try {
    if (audioCtx.state === "suspended") void audioCtx.resume();
    const notes = [880, 1174.66, 1396.91]; // original three-note chime (A5, D6, F6)
    const start = audioCtx.currentTime;
    notes.forEach((freq, idx) => {
      const osc = audioCtx!.createOscillator();
      const gain = audioCtx!.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start + idx * 0.11);
      gain.gain.setValueAtTime(0.0001, start + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.14, start + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + idx * 0.11 + 0.18);
      osc.connect(gain);
      gain.connect(audioCtx!.destination);
      osc.start(start + idx * 0.11);
      osc.stop(start + idx * 0.11 + 0.19);
    });
  } catch {
    /* ignore playback failures when muted/blocked */
  }
}

export function showLiveNotice(id: string, title: string, message?: string) {
  if (seenIds.has(id)) return;
  seenIds.add(id);
  if (seenIds.size > 200) {
    const first = seenIds.values().next().value;
    if (first) seenIds.delete(first);
  }
  playThreeNoteAlert();
  toast(title, {
    description: message,
    duration: 2800,
  });
}
