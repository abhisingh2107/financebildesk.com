import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Shell, useDesk } from "@/components/shell";
import { Button, Field, PageHead, TextInput } from "@/components/ui";
import { authClient } from "@/lib/auth/client";
import { UserButton } from "@/lib/auth/gates";
import { listActivity, updateProfile } from "@/lib/earn/api";
import { errText, fileToImage, formatWhen, formatWhenTime, inr, ledgerLabel, mediaSrc, withdrawalLabel } from "@/lib/earn/format";
import { applyReferralCode, getPlayState, getReferral, saveBgmi } from "@/lib/play/api";
import { celebrateReward } from "@/lib/play/reward-fx";

export const Route = createFileRoute("/profile")({
  component: () => (
    <Shell>
      <ProfilePage />
    </Shell>
  ),
});

function ProfilePage() {
  const desk = useDesk();
  const queryClient = useQueryClient();
  const activity = useQuery({ queryKey: ["activity", desk.userId], queryFn: () => listActivity() });
  const [name, setName] = useState(desk.name);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [clearAvatar, setClearAvatar] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const play = useQuery({ queryKey: ["play", desk.userId], queryFn: () => getPlayState(), enabled: !(Boolean(desk.isSecondaryAdmin) || (desk.role === "admin" && !desk.isOwner)) });
  const [uid, setUid] = useState("");
  const [ign, setIgn] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!play.data?.bgmi) return;
    setUid((current) => current || play.data.bgmi!.uid);
    setIgn((current) => current || play.data.bgmi!.ign);
  }, [play.data]);
  const shown = clearAvatar ? null : mediaSrc(avatar ?? desk.avatar);
  const referral = useQuery({ queryKey: ["referral", desk.userId], queryFn: () => getReferral() });
  const [refCode, setRefCode] = useState("");


  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await updateProfile({ data: { name, avatar, clearAvatar } });
      toast.success("Profile saved");
      setAvatar(null);
      setClearAvatar(false);
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true });
      if (result.error) {
        toast.error(result.error.message ?? "Could not change the password.");
        return;
      }
      toast.success("Password changed");
      setCurrentPassword("");
      setNewPassword("");
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  const isSecondary = Boolean(desk.isSecondaryAdmin) || (desk.role === "admin" && !desk.isOwner);
  const isOwner = Boolean(desk.isOwner);

  return (
    <div>
      <PageHead
        kicker={isSecondary ? "Secondary Admin" : isOwner ? "Owner" : "Profile"}
        title={desk.name}
        lede={isSecondary ? "Apna naam, email aur password yahan manage karo. Doosre users yahan nahi dikhte." : "Your id, earnings, and sign-in details."}
      />
      <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
        <section className="rounded-3xl border border-line bg-card p-5 text-center">
          {shown ? <img src={shown} alt="" className="mx-auto h-28 w-28 rounded-full object-cover" /> : <div className="mx-auto grid h-28 w-28 place-items-center rounded-full bg-paper font-display text-4xl">{desk.name.slice(0, 1).toUpperCase()}</div>}
          <p className="mt-4 font-display text-2xl">{desk.name}</p>
          <p className="text-sm text-muted">{desk.email}</p>
          <p className="mt-2 text-xs text-muted">{desk.emailVerified ? "Email verified" : "Email not verified"}</p>
          {isSecondary ? (
            <p className="mt-3 inline-flex rounded-full bg-copper/10 px-3 py-1 text-[10px] font-semibold tracking-wide text-copper uppercase">Secondary Admin</p>
          ) : isOwner ? (
            <p className="mt-3 inline-flex rounded-full bg-ink px-3 py-1 text-[10px] font-semibold tracking-wide text-paper uppercase">Main Admin · Owner</p>
          ) : null}
        </section>
        <section className="rounded-3xl border border-line bg-card p-5">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted">User ID</dt>
              <dd className="mt-1 break-all font-medium">{desk.userId}</dd>
              <button type="button" className="mt-1 text-xs text-copper" onClick={() => { void navigator.clipboard.writeText(desk.userId); toast.success("User ID copied"); }}>Copy</button>
            </div>
            <div><dt className="text-muted">Registered</dt><dd className="mt-1 font-medium">{formatWhen(desk.registeredAt)}</dd></div>
            {!isSecondary ? (
              <>
                <div><dt className="text-muted">Completed tasks</dt><dd className="mt-1 font-display text-2xl tabular-nums">{desk.approvedCount}</dd></div>
                <div><dt className="text-muted">Total earnings</dt><dd className="mt-1 font-display text-2xl tabular-nums">{inr(desk.wallet.earnedCents)}</dd></div>
              </>
            ) : (
              <div className="sm:col-span-2">
                <dt className="text-muted">Role</dt>
                <dd className="mt-1 text-sm">Secondary Admin — sirf Owner-di hui permissions ke saath desk tools.</dd>
              </div>
            )}
          </dl>
          <div className="mt-5"><UserButton /></div>
        </section>
      </div>
      
      <section className="mb-6">
        <div className="rounded-3xl border border-line bg-card p-5">
          <h2 className="font-display text-2xl">Referral</h2>
          <p className="mt-1 text-sm text-muted">
            Share your code. When your friend completes <strong>2 TDM matches</strong>, you both get <strong>₹10</strong> (₹20 total).
          </p>
          <p className="mt-3 rounded-2xl bg-paper px-4 py-3 font-display text-2xl tracking-wide">
            {referral.data?.code ?? "…"}
          </p>
          <Button
            type="button"
            variant="quiet"
            className="mt-2"
            onClick={() => {
              const c = referral.data?.code;
              if (!c) return;
              void navigator.clipboard.writeText(c).then(() => toast.success("Code copied"));
            }}
          >
            Copy code
          </Button>
          <p className="mt-2 text-xs text-muted">
            Invited {referral.data?.invited ?? 0} · Paid rewards {referral.data?.paidRewards ?? 0}
          </p>
          {!referral.data?.referredBy ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <TextInput
                className="max-w-xs"
                value={refCode}
                onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                placeholder="Friend's referral code"
              />
              <Button
                type="button"
                disabled={busy || !refCode.trim()}
                onClick={() => {
                  setBusy(true);
                  void applyReferralCode({ data: { code: refCode.trim() } })
                    .then(async () => {
                      toast.success("Referral code applied");
                      celebrateReward();
                      setRefCode("");
                      await queryClient.invalidateQueries({ queryKey: ["referral"] });
                    })
                    .catch((e) => toast.error(errText(e)))
                    .finally(() => setBusy(false));
                }}
              >
                Apply
              </Button>
            </div>
          ) : (
            <p className="mt-3 text-sm text-pine">
              Code applied · your TDM {referral.data?.myTdmCompleted ?? 0}/{referral.data?.needTdm ?? 2}
              {referral.data?.myRewardPaid ? " · ₹10 credited" : ""}
            </p>
          )}
        </div>

        </section>
<form className="mt-6 space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={saveProfile}>
        <h2 className="font-display text-2xl">Update profile</h2>
        <Field label="Full name"><TextInput value={name} onChange={(e) => setName(e.target.value)} required minLength={2} /></Field>
        <Field label="Profile picture">
          <input type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm" onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            void fileToImage(file, 640).then((data) => { setAvatar(data); setClearAvatar(false); }).catch((error) => toast.error(errText(error)));
          }} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>Save profile</Button>
          <Button type="button" variant="quiet" onClick={() => { setClearAvatar(true); setAvatar(null); }}>Remove picture</Button>
        </div>
      </form>
{!isSecondary ? (
      <>      <form className="mt-6 space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void saveBgmi({ data: { uid, ign } })
          .then(async () => {
            toast.success("BGMI profile updated");
            await queryClient.invalidateQueries({ queryKey: ["play"] });
          })
          .catch((error) => toast.error(errText(error)))
          .finally(() => setBusy(false));
      }}>
        <h2 className="font-display text-2xl">BGMI profile</h2>
        <p className="text-sm text-muted">Used automatically for tournaments and TDM. Change it here if your UID or name changes.</p>
        <Field label="BGMI UID"><TextInput value={uid} onChange={(e) => setUid(e.target.value)} required /></Field>
        <Field label="In-game name"><TextInput value={ign} onChange={(e) => setIgn(e.target.value)} required /></Field>
        <Button type="submit" disabled={busy}>Save BGMI profile</Button>
      </form>
      </>
      ) : null}
      <form className="mt-6 space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={savePassword}>
        <h2 className="font-display text-2xl">Change password</h2>
        <p className="text-sm text-muted">Works for email accounts. Google and X sign-in do not use a password here.</p>
        <Field label="Current password"><TextInput type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required /></Field>
        <Field label="New password"><TextInput type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={8} /></Field>
        <Button type="submit" disabled={busy}>Change password</Button>
      </form>
      {!isSecondary ? (
      <>
      <h2 className="mt-10 font-display text-2xl">Recent transactions</h2>
      <div className="mt-3 space-y-2">
        {activity.data?.ledger.slice(0, 8).map((row) => (
          <div key={row.id} className="flex justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-sm">
            <span>{ledgerLabel(row.kind)} · {formatWhenTime(row.createdAt)}</span>
            <span className="tabular-nums">{inr(row.amountCents)}</span>
          </div>
        ))}
        {activity.data?.ledger.length === 0 ? <p className="text-sm text-muted">No transactions yet.</p> : null}
      </div>
      <h2 className="mt-8 font-display text-2xl">Recent withdrawals</h2>
      <div className="mt-3 space-y-2">
        {activity.data?.withdrawals.slice(0, 8).map((row) => (
          <div key={row.id} className="flex justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-sm">
            <span>{withdrawalLabel(row.status)} · {formatWhenTime(row.createdAt)}</span>
            <span className="tabular-nums">{inr(row.amountCents)}</span>
          </div>
        ))}
        {activity.data?.withdrawals.length === 0 ? <p className="text-sm text-muted">No withdrawals yet.</p> : null}
      </div>
      </>
      ) : null}
    </div>
  );
}
