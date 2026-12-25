import { useEffect, useState } from "react";
import { toast } from "sonner";
import { errText } from "@/lib/earn/format";
import { pushSetup, savePushSubscription } from "@/lib/play/api";
import { Button } from "./ui";

function decodeKey(value: string) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

export function UserPush() {
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [subscribed, setSubscribed] = useState(false);

  useEffect(() => {
    let active = true;
    async function check() {
      if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        if (active) setReady(true);
        return;
      }
      try {
        const reg = await navigator.serviceWorker.getRegistration("/sw.js");
        const existing = reg ? await reg.pushManager.getSubscription() : null;
        if (active && existing && Notification.permission === "granted") {
          setSubscribed(true);
        }
      } finally {
        if (active) setReady(true);
      }
    }
    void check();
    return () => { active = false; };
  }, []);

  async function enable() {
    setBusy(true);
    try {
      if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        toast.error("This browser does not support push notifications.");
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error("Please allow notifications in your browser settings.");
        return;
      }
      const setup = await pushSetup();
      if (!setup.publicKey) throw new Error("Push notifications are not configured yet.");
      const registration = await navigator.serviceWorker.register("/sw.js");
      const existing = await registration.pushManager.getSubscription();
      const subscription = existing ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeKey(setup.publicKey),
      });
      const json = subscription.toJSON();
      await savePushSubscription({
        data: {
          endpoint: subscription.endpoint,
          p256dh: json.keys?.p256dh ?? "",
          auth: json.keys?.auth ?? "",
        },
      });
      setSubscribed(true);
      toast.success("Match notifications enabled on this browser.");
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  if (!ready || subscribed) return null;
  return (
    <Button type="button" variant="quiet" disabled={busy} onClick={() => void enable()}>
      {busy ? "Enabling…" : "Enable match notifications"}
    </Button>
  );
}
