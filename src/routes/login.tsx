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
  const initialMode: Mode =
    typeof window !== "undefined" &&
    (window.location.search.includes("mode=up") || window.location.hash.includes("signup"))
      ? "up"
      : "in";
  const [mode, setMode] = useState<Mode>(initialMode);
  const [refCode, setRefCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);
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
        setNote(
          "If that email has an account, support was notified. An admin can set a temporary password. You can also sign in with Google or X.",
        );
        return;
      }
      if (password.length < 8) {
        setNote("Use at least 8 characters.");
        return;
      }
      if (mode === "up") {
        if (!acceptPrivacy) {
          setNote("Please accept the Privacy Policy to create an account.");
          return;
        }
        const result = await authClient.signUp.email({ email, password, name, callbackURL: "/" });
        if (result.error) {
          setNote(result.error.message ?? "Could not create the account.");
          return;
        }
        if (refCode.trim()) {
          try {
            sessionStorage.setItem("auric_pending_ref", refCode.trim().toUpperCase());
          } catch {
            /* ignore */
          }
          try {
            const { getMe } = await import("@/lib/earn/api");
            await getMe();
            const { applyReferralCode } = await import("@/lib/play/api");
            await applyReferralCode({ data: { code: refCode.trim() } });
            sessionStorage.removeItem("auric_pending_ref");
          } catch (error) {
            const msg = errText(error);
            if (/not found|own code|already applied|valid referral/i.test(msg)) {
              try { sessionStorage.removeItem("auric_pending_ref"); } catch { /* ignore */ }
              setNote(msg);
            }
          }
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
    <main className="grid min-h-screen bg-[#f4f6fa] lg:grid-cols-2">
      {/* Left — gaming hero (desktop) */}
      <section className="relative hidden overflow-hidden bg-[#0b1f3a] p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-16 top-10 h-64 w-64 rounded-full bg-yellow-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -left-10 bottom-20 h-48 w-48 rounded-full bg-sky-400/10 blur-3xl" />

        <div className="relative z-10">
          <p className="font-display text-4xl tracking-tight">Auric</p>
          <p className="mt-1 text-sm text-white/55">Play · Compete · Win</p>
        </div>

        <div className="relative z-10 max-w-md space-y-5">
          <p className="inline-flex rounded-full bg-yellow-400 px-3 py-1 text-xs font-bold uppercase tracking-wide text-[#0b1f3a]">
            BGMI tournaments
          </p>
          <h1 className="font-display text-5xl leading-[1.1] tracking-tight">
            Play <span className="text-yellow-300">·</span> Compete{" "}
            <span className="text-yellow-300">·</span> Win
          </h1>
          <p className="text-sm leading-relaxed text-white/70">
            Join classic cups and live TDM. One wallet for entries, work, deposits, and winnings.
          </p>
          <div className="grid grid-cols-3 gap-3 pt-2">
            {[
              { k: "TDM", v: "1v1 live" },
              { k: "Cups", v: "Solo & squad" },
              { k: "Wallet", v: "Fast payouts" },
            ].map((item) => (
              <div
                key={item.k}
                className="rounded-2xl border border-white/10 bg-white/5 px-3 py-3 backdrop-blur-sm"
              >
                <p className="text-xs font-semibold text-yellow-300">{item.k}</p>
                <p className="mt-0.5 text-[11px] text-white/60">{item.v}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="relative z-10 text-xs text-white/40">Email, Google, or X</p>
      </section>

      {/* Right — form */}
      <section className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md">
          {/* Mobile hero strip */}
          <div className="mb-6 overflow-hidden rounded-3xl bg-[#0b1f3a] p-5 text-white lg:hidden">
            <p className="font-display text-2xl">Auric</p>
            <p className="mt-1 font-display text-3xl leading-tight">
              Play <span className="text-yellow-300">·</span> Compete{" "}
              <span className="text-yellow-300">·</span> Win
            </p>
            <p className="mt-2 text-xs text-white/65">BGMI cups · live TDM · one wallet</p>
          </div>

          <h2 className="font-display text-4xl text-[#0b1f3a]">
            {mode === "up" ? "Create account" : mode === "forgot" ? "Password help" : "Sign in"}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {mode === "up"
              ? "Start playing tournaments in a minute."
              : mode === "forgot"
                ? "We’ll notify support for a reset."
                : "Welcome back. Your wallet and matches are waiting."}
          </p>

          <div className="mt-6 flex gap-1 rounded-full bg-white p-1 shadow-sm ring-1 ring-black/5">
            {(
              [
                ["in", "Sign in"],
                ["up", "Sign up"],
                ["forgot", "Forgot"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMode(id);
                  setNote("");
                }}
                className={`min-h-11 flex-1 rounded-full px-3 text-sm font-medium transition ${
                  mode === id ? "bg-[#0b1f3a] text-white shadow" : "text-muted hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <form className="mt-6 space-y-4" onSubmit={onSubmit}>
            {mode === "up" ? (
              <Field label="Full name">
                <TextInput
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  minLength={2}
                  autoComplete="name"
                  placeholder="Your name"
                />
              </Field>
            ) : null}
            <Field label="Email">
              <TextInput
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder="you@email.com"
              />
            </Field>
            {mode !== "forgot" ? (
              <Field label="Password" hint="At least 8 characters.">
                <TextInput
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  autoComplete={mode === "up" ? "new-password" : "current-password"}
                  placeholder="••••••••"
                />
              </Field>
            ) : null}
            {mode === "up" ? (
              <Field label="Referral code (optional)" hint="Friend's code — both get ₹10 after 2 completed TDM matches.">
                <TextInput
                  value={refCode}
                  onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                  placeholder="e.g. AURXXXX"
                  autoComplete="off"
                />
              </Field>
            ) : null}
            {mode === "up" ? (
              <label className="flex items-start gap-3 rounded-2xl border border-line bg-white px-3 py-3 text-sm text-ink">
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-[#0b1f3a]"
                  checked={acceptPrivacy}
                  onChange={(e) => setAcceptPrivacy(e.target.checked)}
                  required
                />
                <span>
                  I accept the{" "}
                  <Link to="/rules" className="font-medium text-[#0b1f3a] underline underline-offset-2">
                    Privacy Policy
                  </Link>{" "}
                  and agree to play fair — no cheats, no shared accounts.
                </span>
              </label>
            ) : null}
            {note ? (
              <p className="rounded-2xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{note}</p>
            ) : null}
            <Button
              type="submit"
              disabled={busy || (mode === "up" && !acceptPrivacy)}
              className="w-full !min-h-12 !rounded-full !bg-yellow-400 !text-[#0b1f3a] !font-semibold hover:!brightness-95"
            >
              {busy
                ? "Please wait…"
                : mode === "up"
                  ? "Create account"
                  : mode === "forgot"
                    ? "Request help"
                    : "Sign in"}
            </Button>
          </form>

          {mode !== "forgot" ? (
            <div className="mt-6 space-y-3">
              <div className="flex items-center gap-3 text-xs text-muted">
                <span className="h-px flex-1 bg-line" />
                OR
                <span className="h-px flex-1 bg-line" />
              </div>
              {GROK_PROVIDERS.map((provider) => (
                <Button
                  key={provider.providerId}
                  type="button"
                  variant="quiet"
                  className="w-full !min-h-12 !rounded-full"
                  disabled={busy}
                  onClick={() => {
                    if (mode === "up" && refCode.trim()) {
                      try { sessionStorage.setItem("auric_pending_ref", refCode.trim().toUpperCase()); } catch { /* ignore */ }
                    }
                    setBusy(true);
                    void signIn(provider.providerId, { callbackURL: "/" }).catch((error) => {
                      toast.error(errText(error));
                      setBusy(false);
                    });
                  }}
                >
                  Continue with {provider.label}
                </Button>
              ))}
            </div>
          ) : null}

          <p className="mt-8 text-center text-xs text-muted">
            By continuing you agree to play fair — no cheats, no shared accounts.
          </p>
          <p className="mt-3 text-center text-sm">
            <Link to="/" className="text-[#0b1f3a] underline-offset-2 hover:underline">
              Back to home
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
