import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, PageHead, TextArea, TextInput } from "@/components/ui";
import { adminSearchUsers, adminSetPassword, adminSetUser, adminUserDetail } from "@/lib/earn/api";
import { errText, formatWhen, formatWhenTime, inr, submissionLabel, withdrawalLabel } from "@/lib/earn/format";

export const Route = createFileRoute("/admin/users")({
  component: UsersAdmin,
});

function UsersAdmin() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const users = useQuery({
    queryKey: ["admin", "users", search],
    queryFn: () => adminSearchUsers({ data: search }),
  });

  return (
    <div>
      <PageHead kicker="Admin" title="Manage users" lede="Search by user ID, name, or email. Suspend an account, grant admin, verify an email, or set a temporary password." />
      <form
        className="mb-4 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(query);
        }}
      >
        <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="User ID, name, or email" className="max-w-sm" />
        <Button type="submit" variant="quiet">
          Search
        </Button>
      </form>
      <div className="space-y-3">
        {users.data?.map((user) => (
          <button
            key={user.userId}
            type="button"
            onClick={() => setPicked(user.userId)}
            className="block w-full rounded-3xl border border-line bg-card p-4 text-left"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-display text-2xl">{user.name}</p>
              <p className="text-sm tabular-nums">{inr(user.availableCents)} available</p>
            </div>
            <p className="text-sm text-muted">{user.email}</p>
            <p className="text-xs break-all text-muted">{user.userId}</p>
            <p className="mt-2 text-xs text-muted">
              {user.role} · {user.status} · {user.emailVerified ? "verified email" : "email not verified"}
            </p>
          </button>
        ))}
      </div>
      {picked ? <UserDrawer userId={picked} onClose={() => setPicked(null)} /> : null}
    </div>
  );
}

function UserDrawer({ userId, onClose }: { userId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ["admin", "user", userId],
    queryFn: () => adminUserDetail({ data: userId }),
  });
  const [password, setPassword] = useState("");
  const [reason, setReason] = useState("");
  const [reportId, setReportId] = useState("");
  const user = detail.data?.user;
  const verified = (detail.data?.reports ?? []).filter((report) => report.status === "verified" && report.accusedUserId === userId);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["admin", "user", userId] });
    await queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
  }

  return (
    <div className="fixed inset-0 z-40 grid items-end bg-ink/40 sm:items-center sm:justify-center" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full overflow-auto rounded-t-3xl bg-paper p-5 sm:max-w-lg sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        {detail.isLoading || !user ? <p className="text-sm">Loading…</p> : null}
        {user && detail.data ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-3xl">{user.name}</h2>
                <p className="text-sm text-muted">{user.email}</p>
                <p className="mt-1 text-xs break-all">{user.userId}</p>
              </div>
              <Button type="button" variant="ghost" onClick={onClose}>
                Close
              </Button>
            </div>
            <p className="mt-3 text-sm text-muted">
              Joined {formatWhen(user.registeredAt)} · earned {inr(user.earnedCents)} · {user.role} · {user.status}
            </p>
            {detail.data.suspensionReason ? <p className="mt-2 text-sm">Last suspension reason: {detail.data.suspensionReason}</p> : null}
            <div className="mt-4 flex flex-wrap gap-2">
              {user.status !== "active" ? (
                <Button
                  variant="quiet"
                  onClick={() =>
                    void adminSetUser({
                      data: { userId, status: "active", role: null, emailVerified: null, reason: "", reportId: "" },
                    })
                      .then(refresh)
                      .catch((error) => toast.error(errText(error)))
                  }
                >
                  Activate
                </Button>
              ) : null}
              <Button
                variant="quiet"
                onClick={() =>
                  void adminSetUser({
                    data: { userId, role: user.role === "admin" ? "user" : "admin", status: null, emailVerified: null, reason: "", reportId: "" },
                  })
                    .then(refresh)
                    .catch((error) => toast.error(errText(error)))
                }
              >
                {user.role === "admin" ? "Remove admin" : "Make admin"}
              </Button>
              <Button
                variant="quiet"
                onClick={() =>
                  void adminSetUser({
                    data: { userId, emailVerified: !user.emailVerified, status: null, role: null, reason: "", reportId: "" },
                  })
                    .then(refresh)
                    .catch((error) => toast.error(errText(error)))
                }
              >
                {user.emailVerified ? "Mark email unverified" : "Mark email verified"}
              </Button>
            </div>
            {user.status === "active" ? (
              <form
                className="mt-4 space-y-3 rounded-2xl bg-card p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void adminSetUser({
                    data: { userId, status: "suspended", role: null, emailVerified: null, reason, reportId },
                  })
                    .then(() => {
                      toast.success("Account suspended");
                      setReason("");
                      return refresh();
                    })
                    .catch((error) => toast.error(errText(error)));
                }}
              >
                <h3 className="font-display text-xl">Suspend</h3>
                <p className="text-sm text-muted">Only after a cheating report is verified. The reason is stored with the account.</p>
                <Field label="Verified report">
                  <select
                    className="w-full rounded-2xl border border-line bg-paper px-3 py-3 text-sm"
                    value={reportId}
                    onChange={(event) => setReportId(event.target.value)}
                    required
                  >
                    <option value="">Choose evidence</option>
                    {verified.map((report) => (
                      <option key={report.id} value={report.id}>
                        {report.message.slice(0, 80)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Reason">
                  <TextArea value={reason} onChange={(event) => setReason(event.target.value)} required minLength={8} />
                </Field>
                <Button type="submit" disabled={verified.length === 0}>Suspend account</Button>
                {verified.length === 0 ? <p className="text-sm text-muted">No verified report names this user yet.</p> : null}
              </form>
            ) : null}
            {detail.data.hasPassword ? (
              <form
                className="mt-4 flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void adminSetPassword({ data: { userId, password } })
                    .then(() => {
                      toast.success("Temporary password set");
                      setPassword("");
                    })
                    .catch((error) => toast.error(errText(error)));
                }}
              >
                <Field label="Temporary password">
                  <TextInput type="text" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
                </Field>
                <Button type="submit">Set password</Button>
              </form>
            ) : (
              <p className="mt-4 text-sm text-muted">This person signs in with Google or X. There is no password to reset.</p>
            )}
            <h3 className="mt-6 font-display text-xl">Task history</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {detail.data.tasks.map((task) => (
                <li key={task.id} className="flex justify-between gap-3">
                  <span>
                    {task.title} · {submissionLabel(task.status)}
                  </span>
                  <span className="tabular-nums">{inr(task.rewardCents)}</span>
                </li>
              ))}
              {detail.data.tasks.length === 0 ? <li className="text-muted">No submissions.</li> : null}
            </ul>
            <h3 className="mt-6 font-display text-xl">Withdrawals</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {detail.data.withdrawals.map((row) => (
                <li key={row.id} className="flex justify-between gap-3">
                  <span>
                    {withdrawalLabel(row.status)} · {formatWhenTime(row.createdAt)}
                  </span>
                  <span className="tabular-nums">{inr(row.amountCents)}</span>
                </li>
              ))}
              {detail.data.withdrawals.length === 0 ? <li className="text-muted">No withdrawals.</li> : null}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}
