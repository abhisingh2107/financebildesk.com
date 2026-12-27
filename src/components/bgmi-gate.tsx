import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { errText } from "@/lib/earn/format";
import { getPlayState, saveBgmi } from "@/lib/play/api";
import { useDesk } from "./shell";
import { Button, Field, TextInput } from "./ui";

export function BgmiGate({ children }: { children: ReactNode }) {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const play = useQuery({ queryKey: ["play", desk.userId], queryFn: () => getPlayState() });
  const [uid, setUid] = useState("");
  const [ign, setIgn] = useState("");
  const [busy, setBusy] = useState(false);

  if (play.isLoading) return <p className="text-sm text-muted">Opening your BGMI profile…</p>;
  if (play.isError) return <p className="text-sm text-copper">{errText(play.error)}</p>;
  if (play.data?.bgmi) return children;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await saveBgmi({ data: { uid, ign } });
      toast.success("BGMI profile saved");
      await queryClient.invalidateQueries({ queryKey: ["play"] });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="max-w-md space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={onSubmit}>
      <h2 className="font-display text-3xl">Your BGMI profile</h2>
      <p className="text-sm text-muted">Saved once. Tournaments and TDM use this UID and in-game name. You can change it later from Profile.</p>
      <Field label="BGMI UID" hint="6–15 digits">
        <TextInput inputMode="numeric" value={uid} onChange={(e) => setUid(e.target.value)} required placeholder="5123456789" />
      </Field>
      <Field label="BGMI name" hint="2–16 characters">
        <TextInput value={ign} onChange={(e) => setIgn(e.target.value)} required placeholder="Auric" />
      </Field>
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save and continue"}</Button>
    </form>
  );
}
