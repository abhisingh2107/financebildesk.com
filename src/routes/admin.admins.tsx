import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, TextInput } from "@/components/ui";
import { errText, formatWhenTime } from "@/lib/earn/format";
import { listAdminAudit } from "@/lib/play/api";
import {
  listSecondaryAdmins,
  removeSecondaryAdmin,
  setSecondaryAdminPermissions,
} from "@/lib/play/gaps-endpoints";

export const Route = createFileRoute("/admin/admins")({
  component: ManageAdminsPage,
});

const PERMISSION_LABELS: { key: string; label: string }[] = [
  { key: "withdraw", label: "1. Withdrawal" },
  { key: "deposit", label: "2. Deposit" },
  { key: "bonus", label: "3. Bonus" },
  { key: "tournament", label: "4. Tournament" },
  { key: "tdm_matches", label: "5. TDM Match" },
  { key: "cheating_reports", label: "6. Cheating & Reports" },
  { key: "transactions", label: "7. Transaction" },
  { key: "work_tasks", label: "8. Work Task" },
  { key: "notifications", label: "9. Notification & Staff Alert" },
  { key: "support_inbox", label: "10. Support inbox" },
];

function actionLabel(action: string) {
  return action.replaceAll("_", " ");
}

function ManageAdminsPage() {
  const qc = useQueryClient();
  const [targetUserId, setTargetUserId] = useState("");
  const [perms, setPerms] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState<"active" | "suspended">("active");
  const [busy, setBusy] = useState(false);
  const [historyAdminId, setHistoryAdminId] = useState<string | null>(null);

  const admins = useQuery({
    queryKey: ["admin-secondary-list"],
    queryFn: () => listSecondaryAdmins(),
  });

  const history = useQuery({
    queryKey: ["admin-audit", historyAdminId],
    queryFn: () => listAdminAudit({ data: { adminId: historyAdminId } }),
    enabled: Boolean(historyAdminId),
  });

  async function saveAdmin() {
    if (!targetUserId.trim()) {
      toast.error("Enter a valid User ID.");
      return;
    }
    setBusy(true);
    try {
      await setSecondaryAdminPermissions({
        data: { targetUserId: targetUserId.trim(), permissions: perms, status },
      });
      toast.success("Secondary Admin permissions saved.");
      setTargetUserId("");
      setPerms({});
      await qc.invalidateQueries({ queryKey: ["admin-secondary-list"] });
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeAdmin(userId: string) {
    setBusy(true);
    try {
      await removeSecondaryAdmin({ data: { targetUserId: userId } });
      toast.success("Secondary Admin removed.");
      if (historyAdminId === userId) setHistoryAdminId(null);
      await qc.invalidateQueries({ queryKey: ["admin-secondary-list"] });
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs tracking-[0.16em] text-copper uppercase">Owner Only</p>
        <h1 className="font-display text-3xl">Manage Admins</h1>
        <p className="mt-1 text-sm text-muted">
          Promote existing users to Secondary Admin and assign individual ON/OFF permissions. Open an admin’s
          profile history to see only what that admin approved, edited, or decided.
        </p>
      </div>

      <section className="space-y-4 rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-xl">Add or Edit Secondary Admin</h2>
        <Field label="User ID">
          <TextInput
            value={targetUserId}
            onChange={(e) => setTargetUserId(e.target.value)}
            placeholder="Paste existing user_id"
          />
        </Field>
        <div className="flex flex-wrap gap-3">
          {PERMISSION_LABELS.map((item) => (
            <label
              key={item.key}
              className="flex items-center gap-2 rounded-xl border border-line bg-paper px-3 py-2 text-xs"
            >
              <input
                type="checkbox"
                checked={Boolean(perms[item.key])}
                onChange={(e) =>
                  setPerms((prev) => ({ ...prev, [item.key]: e.target.checked }))
                }
              />
              {item.label}
            </label>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <select
            className="rounded-xl border border-line bg-paper px-3 py-2 text-sm"
            value={status}
            onChange={(e) => setStatus(e.target.value as "active" | "suspended")}
          >
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
          <Button type="button" disabled={busy} onClick={() => void saveAdmin()}>
            {busy ? "Saving…" : "Save Permissions"}
          </Button>
        </div>
      </section>

      <section className="space-y-3 rounded-3xl border border-line bg-card p-5">
        <h2 className="font-display text-xl">Current Secondary Admins</h2>
        {admins.isLoading ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : !admins.data?.length ? (
          <p className="text-sm text-muted">No Secondary Admins assigned yet.</p>
        ) : (
          <div className="space-y-3">
            {admins.data.map((adm) => (
              <div
                key={adm.userId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-paper p-4"
              >
                <div>
                  <p className="font-medium">
                    {adm.displayName} <span className="text-xs text-muted">({adm.userId})</span>
                  </p>
                  <p className="text-xs text-muted">
                    Status: {adm.status} · Permissions:{" "}
                    {Object.entries(adm.permissions ?? {})
                      .filter(([, v]) => v)
                      .map(([k]) => k)
                      .join(", ") || "None"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="quiet"
                    onClick={() =>
                      setHistoryAdminId((prev) => (prev === adm.userId ? null : adm.userId))
                    }
                  >
                    {historyAdminId === adm.userId ? "Hide history" : "View history"}
                  </Button>
                  <Button
                    type="button"
                    variant="quiet"
                    onClick={() => {
                      setTargetUserId(adm.userId);
                      setPerms(adm.permissions ?? {});
                      setStatus(adm.status);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="quiet"
                    disabled={busy}
                    onClick={() => void removeAdmin(adm.userId)}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {historyAdminId ? (
        <section className="space-y-3 rounded-3xl border border-line bg-card p-5">
          <h2 className="font-display text-xl">Admin action history</h2>
          <p className="text-sm text-muted">
            Only actions by this secondary admin (approvals, bonuses, TDM decisions, deposits, withdrawals). Not
            the full site history.
          </p>
          {history.isLoading ? <p className="text-sm text-muted">Loading…</p> : null}
          {!history.isLoading && !history.data?.length ? (
            <p className="text-sm text-muted">No actions logged for this admin yet.</p>
          ) : null}
          <div className="space-y-2">
            {history.data?.map((row) => (
              <article key={row.id} className="rounded-2xl border border-line bg-paper px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium capitalize">{actionLabel(row.action)}</p>
                  <p className="text-xs text-muted">{formatWhenTime(row.createdAt)}</p>
                </div>
                <p className="mt-1 text-sm text-muted">{row.detail}</p>
                {row.targetId ? <p className="mt-1 text-xs text-muted">Target: {row.targetId}</p> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
