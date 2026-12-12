import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { BootScreen } from "@/components/shell";
import { Button, Field, TextInput } from "@/components/ui";
import { GROK_PROVIDERS, authClient, signIn } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { requestPasswordHelp } from "@/lib/earn/api";
import { errText } from "@/lib/earn/format";

export const Route = createFileRoute("/login")({ component: LoginPage });

type Mode = "in" | "up" | "forgot";

function LoginPage() {
  const navigate = useNavigate();
  const [mounted, setMounted] = useState(false);
  const { user, isPending } = useCurrentUserState();
  const [mode, setMode] = useState<Mode>("in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (mounted && !isPending && user) void navigate({ to: "/" });
  }, [mounted, isPending, user, navigate]);
  if (!mounted || isPending || user) return <BootScreen />;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNote("");
    try {
      if (mode === "forgot") {
        await requestPasswordHelp({ data: email });
        setNote("If that email has an account, the desk was notified. An admin can set a temporary password. You can also sign in with Google or X.");
        return;
      }
      if (password.length < 8) {
        setNote("Use at least 8 characters.");
        return;
      }
      if (mode === "up") {
        const result = await authClient.signUp.email({ email, password, name, callbackURL: "/" });
        if (result.error) {
          setNote(result.error.message ?? "Could not create the account.");
          return;
        }
      } else {
        const result = await authClient.signIn.email({ email, password, callbackURL: "/" });
        if (result.error) {
          setNote(result.error.message ?? "Could not sign in.");
          return;
        }
      }
      toast.success(mode === "up" ? "Account created" : "Signed in");
      await navigate({ to: "/" });
    } catch (error) {
      setNote(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen bg-paper lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-sidebar p-10 text-paper lg:flex">
        <p className="font-display text-4xl">Auric</p>
        <div>
          <h1 className="max-w-sm font-display text-5xl leading-tight">The desk pays what it approves.</h1>
          <p className="mt-4 max-w-sm text-sm text-paper/70">One wallet. Four kinds of work. Withdrawals leave your available balance the moment you request them.</p>
        </div>
        <p className="text-xs text-paper/50">Email, Google, or X.</p>
      </section>
      <section className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md">
          <Link to="/" className="font-display text-3xl lg:hidden">Auric</Link>
          <h2 className="mt-6 font-display text-4xl">{mode === "up" ? "Create your desk" : mode === "forgot" ? "Password help" : "Sign in"}</h2>
          <div className="mt-6 flex gap-2 text-sm">
            {([["in", "Sign in"], ["up", "Sign up"], ["forgot", "Forgot"]] as const).map(([id, label]) => (
              <button key={id} type="button" onClick={() => { setMode(id); setNote(""); }} className={`min-h-11 rounded-full px-3 ${mode === id ? "bg-ink text-paper" : "text-muted"}`}>{label}</button>
            ))}
          </div>
          <form className="mt-6 space-y-4" onSubmit={onSubmit}>
            {mode === "up" ? (
              <Field label="Full name"><TextInput value={name} onChange={(e) => setName(e.target.value)} required minLength={2} autoComplete="name" /></Field>
            ) : null}
            <Field label="Email"><TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></Field>
            {mode !== "forgot" ? (
              <Field label="Password" hint="At least 8 characters.">
                <TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete={mode === "up" ? "new-password" : "current-password"} />
              </Field>
            ) : (
              <p className="text-sm leading-relaxed text-muted">This host does not send reset mail. We notify an admin, who can set a temporary password. Then change it from your profile.</p>
            )}
            {note ? <p className="text-sm text-copper">{note}</p> : null}
            <Button type="submit" disabled={busy} className="w-full">{busy ? "Working…" : mode === "up" ? "Create account" : mode === "forgot" ? "Notify the desk" : "Sign in"}</Button>
          </form>
          <div className="my-6 flex items-center gap-3 text-xs tracking-[0.14em] text-muted uppercase">
            <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
          </div>
          <div className="space-y-2">
            {GROK_PROVIDERS.map((provider) => (
              <Button key={provider.providerId} type="button" variant="quiet" className="w-full" onClick={() => void signIn(provider.providerId, { callbackURL: "/" })}>
                Continue with {provider.label}
              </Button>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
