import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ackStaff, pushSetup, savePushSubscription, staffFeed } from "@/lib/play/api";
import { errText, formatWhenTime } from "@/lib/earn/format";
import { Button } from "./ui";

function chime(ctx: AudioContext) {
  const now = ctx.currentTime;
  const notes = [880, 1174];
  notes.forEach((freq, index) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const start = now + index * 0.09;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.06, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.3);
  });
}

function audioContext() {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  return new AudioCtx();
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export function StaffAlerts() {
  const queryClient = useQueryClient();
  const feed = useQuery({ queryKey: ["staff-feed"], queryFn: () => staffFeed(), refetchInterval: 4000 });
  const seen = useRef<Set<string> | null>(null);
  const sound = useRef<AudioContext | null>(null);
  const [open, setOpen] = useState(false);
  const notes = feed.data?.notes ?? [];
  const unread = notes.filter((note) => !note.ackedAt);

  useEffect(() => {
    if (!feed.data) return;
    const fresh = feed.data.notes.filter((note) => !note.ackedAt);
    if (seen.current === null) {
      seen.current = new Set(feed.data.notes.map((note) => note.id));
      const recent = fresh.filter((note) => Date.now() - new Date(note.createdAt).getTime() < 20000);
      if (recent.length) {
        if (sound.current?.state === "running") chime(sound.current);
        setOpen(true);
      }
      return;
    }
    const newcomers = fresh.filter((note) => !seen.current?.has(note.id));
    for (const note of feed.data.notes) seen.current.add(note.id);
    if (newcomers.length) {
      if (sound.current?.state === "running") chime(sound.current);
      setOpen(true);
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        for (const note of newcomers) {
          new Notification(note.title, { body: note.body });
        }
      }
    }
  }, [feed.data]);

  async function enableAlerts() {
    try {
      const ctx = sound.current ?? audioContext();
      sound.current = ctx;
      if (ctx?.state === "suspended") await ctx.resume();
      if (ctx && ctx.state === "running") chime(ctx);
      if (typeof Notification !== "undefined") await Notification.requestPermission();
      const setup = await pushSetup();
      if (!setup.publicKey || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        toast.success(
          typeof Notification !== "undefined" && Notification.permission === "granted"
            ? "Browser alerts are on while this desk is open"
            : "Alerts stay inside the desk",
        );
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js");
      const existing = await registration.pushManager.getSubscription();
      const subscription = existing ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(setup.publicKey),
      });
      const json = subscription.toJSON();
      await savePushSubscription({
        data: {
          endpoint: subscription.endpoint,
          p256dh: json.keys?.p256dh ?? "",
          auth: json.keys?.auth ?? "",
        },
      });
      toast.success("Browser permission saved. Alerts show while Auric is open. Closed-tab delivery is not guaranteed.");
    } catch (error) {
      toast.error(errText(error));
    }
  }

  if (!feed.data) return null;
  return (
    <div className="fixed top-16 right-3 z-40 w-[min(22rem,calc(100vw-1.5rem))]">
      <button type="button" onClick={() => setOpen((value) => !value)} className="ml-auto flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 text-sm text-paper shadow-sm">
        Staff alerts
        {unread.length ? <span className="rounded-full bg-copper px-2 py-0.5 text-xs">{unread.length}</span> : null}
      </button>
      {open ? (
        <div className="mt-2 max-h-[70vh] space-y-2 overflow-auto rounded-3xl border border-line bg-card p-3 shadow-sm">
          <div className="flex items-center justify-between gap-2 px-1">
            <p className="text-sm font-medium">Match desk</p>
            <Button type="button" variant="quiet" className="min-h-9 px-3" onClick={() => void enableAlerts()}>Enable sound & push</Button>
          </div>
          {notes.length === 0 ? <p className="px-1 py-3 text-sm text-muted">No staff alerts yet.</p> : null}
          {notes.slice(0, 12).map((note) => (
            <article key={note.id} className={`rounded-2xl px-3 py-2 ${note.ackedAt ? "bg-paper/70" : "bg-paper"}`}>
              <p className="text-sm font-medium">{note.title}</p>
              <p className="text-xs leading-relaxed text-muted">{note.body}</p>
              <p className="mt-1 text-xs text-muted">{formatWhenTime(note.createdAt)} · {note.code}</p>
              <div className="mt-2 flex gap-2">
                <Link to="/tdm/$matchId" params={{ matchId: note.matchId }} className="text-xs font-medium text-copper">Open match</Link>
                {!note.ackedAt ? (
                  <button
                    type="button"
                    className="text-xs text-muted"
                    onClick={() => {
                      void ackStaff({ data: { id: note.id } }).then(() => queryClient.invalidateQueries({ queryKey: ["staff-feed"] }));
                    }}
                  >
                    Mark read
                  </button>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}
