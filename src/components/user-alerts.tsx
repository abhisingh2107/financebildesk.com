import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { listNotifications } from "@/lib/earn/api";
import { unlockNotificationAudio, showLiveNotice } from "@/lib/play/notify-client";
import { useDesk } from "./shell";

/**
 * Real-time user notification watcher.
 * - Polls the notifications table
 * - Shows instant toast + sound for new events (e.g. opponent joined)
 * - Deduplicates by notification id (client + server ids)
 * - Does not touch StaffAlerts
 */
export function UserAlerts() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const seen = useRef<Set<string> | null>(null);
  const unlocked = useRef(false);

  const notes = useQuery({
    queryKey: ["user-alerts", desk.userId],
    queryFn: () => listNotifications(),
    refetchInterval: 4000,
    refetchIntervalInBackground: true,
  });

  // Unlock audio on first user gesture so mobile browsers allow playback
  useEffect(() => {
    if (typeof window === "undefined") return;
    const unlock = () => {
      if (unlocked.current) return;
      unlocked.current = true;
      unlockNotificationAudio();
    };
    window.addEventListener("pointerdown", unlock, { once: true, passive: true });
    window.addEventListener("keydown", unlock, { once: true });
    window.addEventListener("touchstart", unlock, { once: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("touchstart", unlock);
    };
  }, []);

  useEffect(() => {
    if (!notes.data) return;

    // First load: seed seen set, only alert on very recent unread items
    if (seen.current === null) {
      seen.current = new Set(notes.data.map((n) => n.id));
      const recent = notes.data.filter((n) => {
        if (n.read) return false;
        const age = Date.now() - new Date(n.createdAt).getTime();
        return age < 25_000;
      });
      for (const note of recent) {
        showLiveNotice(note.id, note.title, note.body);
      }
      if (recent.length) {
        void queryClient.invalidateQueries({ queryKey: ["me"] });
      }
      return;
    }

    const newcomers = notes.data.filter((n) => !seen.current!.has(n.id));
    for (const note of notes.data) seen.current!.add(note.id);

    // Cap memory
    if (seen.current.size > 300) {
      const ids = [...seen.current];
      seen.current = new Set(ids.slice(-200));
    }

    if (newcomers.length === 0) return;

    for (const note of newcomers) {
      showLiveNotice(note.id, note.title, note.body);
    }
    // Refresh unread badge on the desk
    void queryClient.invalidateQueries({ queryKey: ["me"] });
    void queryClient.invalidateQueries({ queryKey: ["notes", desk.userId] });
  }, [notes.data, queryClient, desk.userId]);

  return null;
}
