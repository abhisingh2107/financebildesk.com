import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, TextInput } from "@/components/ui";
import { errText } from "@/lib/earn/format";
import {
  listSecondaryAdmins,
  removeSecondaryAdmin,
  setSecondaryAdminPermissions,
} from "@/lib/play/gaps-endpoints";

export const Route = createFileRoute("/admin/admins")({
  component: ManageAdminsPage,
});

const PERMISSION_LABELS: { key: string; label: string }[] = [
  { key: "dashboard", label: "Dashboard" },
  { key: "users", label: "Users" },
  { key: "deposit", label: "Deposit" },
  { key: "withdraw", label: "Withdraw" },
  { key: "tournament", label: "Tournament" },
  { key: "tdm_matches", label: "TDM Matches" },
  { key: "disputes", label: "Disputes" },
  { key: "cheating_reports", label: "Cheating Reports" },
  { key: "warnings", label: "Warnings" },
  { key: "wallet", label: "Wallet & Stark Points" },
  { key: "notifications", label: "Notifications" },
  { key: "reports", label: "Reports & Logs" },
  { key: "settings", label: "Settings" },
];

function ManageAdminsPage() {
  const qc = useQueryClient();
  const [targetUserId, setTargetUserId] = useState("");
  const [perms, setPerms] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState<"active" | "suspended">("active");
  const [busy, setBusy] = useState(false);

  const admins = useQuery({
    queryKey: ["admin-secondary-list"],
    queryFn: () => listSecondaryAdmins(),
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
          Promote existing users to Secondary Admin and assign individual ON/OFF permissions.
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
                <div className="flex gap-2">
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
    </div>
  );
}
