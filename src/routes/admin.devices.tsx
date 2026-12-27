import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Button, PageHead } from "@/components/ui";
import { listDuplicateClusters, ownerDeviceAction } from "@/lib/device/api";
import type { DeviceCluster } from "@/lib/device/types";
import { errText, formatWhenTime } from "@/lib/earn/format";

export const Route = createFileRoute("/admin/devices")({ component: DevicesAdmin });

function DevicesAdmin() {
  const clusters = useQuery({
    queryKey: ["admin", "devices"],
    queryFn: () => listDuplicateClusters(),
    refetchInterval: 20000,
  });
  const data = clusters.data;

  return (
    <div>
      <PageHead
        kicker="Owner"
        title="Same device & same IP"
        lede="Accounts that signed in from one phone, or from the same Wi-Fi, show up here. A saved device id means the same browser. A matching fingerprint plus IP usually means the same phone even after site data was cleared. The same IP alone can also be two phones on one Wi-Fi — read that line before you suspend."
      />
      {clusters.isLoading ? <p className="text-sm text-muted">Checking devices…</p> : null}
      {clusters.isError ? <p className="text-sm text-copper">{errText(clusters.error)}</p> : null}
      {data ? (
        <p className="mb-5 text-sm text-muted">
          {data.trackedAccounts} account{data.trackedAccounts === 1 ? "" : "s"} have checked in. Signals are saved when someone opens the app while signed in.
        </p>
      ) : null}
      <Section
        title="Same phone"
        empty="No shared phone yet. New sign-ins on a phone that already has an account will appear here."
        clusters={data?.deviceClusters ?? []}
      />
      <Section
        title="Same IP / same Wi-Fi"
        empty="No shared network yet. Two or three accounts on one Wi-Fi will be listed together."
        clusters={data?.networkClusters ?? []}
      />
    </div>
  );
}

function Section({ title, empty, clusters }: { title: string; empty: string; clusters: DeviceCluster[] }) {
  return (
    <section className="mb-8">
      <h2 className="font-display text-2xl">{title}</h2>
      {!clusters.length ? <p className="mt-2 text-sm text-muted">{empty}</p> : null}
      <div className="mt-3 space-y-3">
        {clusters.map((cluster) => (
          <article key={cluster.id} className="rounded-3xl border border-line bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium">{cluster.title}</p>
              <p className="text-xs text-copper">{cluster.accounts.length} accounts · {cluster.signal}</p>
            </div>
            <p className="mt-1 text-sm text-muted">{cluster.detail}</p>
            <div className="mt-3 space-y-2">
              {cluster.accounts.map((account) => (
                <AccountRow key={`${cluster.id}-${account.userId}`} account={account} />
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function AccountRow({ account }: { account: DeviceCluster["accounts"][number] }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const touch = account.touchPoints > 0 ? "touch" : "no touch";

  async function act(action: "suspend" | "activate") {
    setBusy(true);
    try {
      await ownerDeviceAction({
        data: {
          targetUserId: account.userId,
          action,
          note: action === "suspend" ? "Multiple accounts on the same device or the same IP." : "",
        },
      });
      toast.success(action === "suspend" ? "Account suspended" : "Account activated");
      await queryClient.invalidateQueries({ queryKey: ["admin", "devices"] });
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-line bg-paper px-3 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{account.name}</p>
          <p className="truncate text-sm text-muted">{account.email}</p>
          <p className="mt-1 text-xs break-all text-muted">{account.userId}</p>
          <p className="mt-1 text-xs text-muted">
            {account.role} · {account.status} · last seen {formatWhenTime(account.lastSeen)} · {account.platform || "unknown"} · {account.screen || "screen n/a"} · {touch}
          </p>
        </div>
        {account.isOwner ? (
          <span className="text-xs font-medium text-muted">Owner</span>
        ) : account.status === "suspended" ? (
          <Button type="button" variant="quiet" disabled={busy} onClick={() => void act("activate")}>
            Activate
          </Button>
        ) : (
          <Button type="button" variant="quiet" disabled={busy} onClick={() => void act("suspend")}>
            Suspend
          </Button>
        )}
      </div>
    </div>
  );
}
