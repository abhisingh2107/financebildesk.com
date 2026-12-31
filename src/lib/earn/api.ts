import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, type Sql } from "@/lib/db"
import { pruneUserNotifications } from "@/lib/notifications-prune";

const CATS = ["app", "review", "yt", "campaign"] as const;

async function ensureTaskMeta(sql: Sql) {
  await sql`alter table tasks add column if not exists meta jsonb not null default '{}'::jsonb`;
  await sql`alter table submissions add column if not exists proof_image_2 text`;
}

let workCategoriesReady: Promise<void> | null = null;

/** Old DB check only allowed calling/app/review/qr. YT and Campaign were rejected on insert. */
export async function ensureWorkCategories(sql: Sql) {
  workCategoriesReady ??= (async () => {
    await sql`alter table tasks drop constraint if exists tasks_category_check`;
    await sql`alter table tasks drop constraint if exists task_category_check`;
    await sql`
      alter table tasks add constraint tasks_category_check
      check (category in ('calling', 'app', 'review', 'qr', 'yt', 'campaign'))
    `;
    await sql`
      update platform_settings
      set categories = (
        select coalesce(jsonb_agg(elem), '[]'::jsonb)
        from (
          select distinct elem from (
            select jsonb_array_elements_text(categories) as elem
            union all select 'yt'
            union all select 'campaign'
          ) u
        ) s
      )
      where id = 1
        and (not (categories ? 'yt') or not (categories ? 'campaign'))
    `;
  })().catch((error) => {
    workCategoriesReady = null;
    throw error;
  });
  return workCategoriesReady;
}

function readMeta(meta: unknown) {
  const m = meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {};
  const s = (k: string) => String(m[k] ?? "").trim();
  return {
    processText: s("processText"),
    campaignLink: s("campaignLink"),
    formLink: s("formLink"),
    extraLink: s("extraLink"),
    extraLinkTitle: s("extraLinkTitle"),
    importantNote: s("importantNote"),
    youtubeUrl: s("youtubeUrl"),
  };
}

const METHODS = ["upi", "bank"] as const;
type CategoryId = (typeof CATS)[number];
type MethodId = (typeof METHODS)[number];

export type Settings = {
  siteName: string;
  minWithdrawCents: number;
  maxWithdrawCents: number;
  registrationOpen: boolean;
  maintenanceMode: boolean;
  categories: CategoryId[];
  paymentMethods: MethodId[];
  depositUpi: string;
  depositPayee: string;
  /** Owner-uploaded deposit QR image (data URL) or empty. First slot, kept for older screens. */
  depositQr: string;
  /** Up to 5 UPI IDs. Deposit Refresh walks this list. */
  depositUpis: string[];
  /** Up to 5 QR images. Deposit Refresh walks this list. */
  depositQrs: string[];
  supportTelegram: string;
};

export type WalletSnap = {
  availableCents: number;
  pendingCents: number;
  earnedCents: number;
  withdrawnCents: number;
  wagerRemainingCents: number;
};

export type Me =
  | { blocked: "registration_closed" }
  | {
      blocked: null;
      userId: string;
      email: string;
      emailVerified: boolean;
      registeredAt: string;
      name: string;
      avatar: string | null;
      role: "user" | "admin";
      status: "active" | "suspended";
      isOwner: boolean;
      /** null = full access (owner); otherwise only keys with true are allowed */
      permissions: Record<string, boolean> | null;
      isSecondaryAdmin: boolean;
      wallet: WalletSnap;
      approvedCount: number;
      rejectedCount: number;
      pendingCount: number;
      withdrawalCount: number;
      unread: number;
      settings: Settings;
    };

export type TaskCard = {
  id: string;
  category: CategoryId;
  title: string;
  description: string;
  instructions: string;
  rewardCents: number;
  contactNumber: string | null;
  externalLink: string | null;
  hasImage: boolean;
  startsAt: string;
  deadline: string;
  active: boolean;
  myStatus: "pending" | "approved" | "rejected" | null;
  /** Campaign / YT extra fields */
  processText: string;
  campaignLink: string;
  formLink: string;
  extraLink: string;
  extraLinkTitle: string;
  importantNote: string;
  youtubeUrl: string;
};

export type TaskDetail = TaskCard & {
  imageData: string | null;
  proofNote: string | null;
  proofUrl: string | null;
  rejectionReason: string | null;
};

const SUBMIT_MSG: Record<string, string> = {
  no_profile: "Open the app once so your wallet can be created, then try again.",
  suspended: "Your account is suspended.",
  maintenance: "The desk is in maintenance. Submissions are paused.",
  image_too_large: "That image is too large.",
  proof_required: "Add a note, a link, or a screenshot.",
  unavailable: "This task is not open.",
  closed: "This task is outside its start time or deadline.",
  already_done: "You were already paid for this task.",
  already_pending: "This proof is already waiting for review.",
};

const WITHDRAW_MSG: Record<string, string> = {
  no_profile: "Your wallet is not ready yet.",
  no_wallet: "Your wallet is not ready yet.",
  suspended: "Your account is suspended.",
  maintenance: "Withdrawals are paused during maintenance.",
  below_min: "That amount is below the minimum withdrawal.",
  above_max: "That amount is above the maximum withdrawal.",
  method_disabled: "That payment method is turned off.",
  upi_required: "Enter a UPI ID.",
  bank_required: "Enter the account holder, account number, and IFSC.",
  deposit_required: "Deposit at least ₹100 once (approved) before you can withdraw. Bonus balance alone cannot be withdrawn first.",
  wager_locked: "Finish your bonus wager (3×) before withdrawing. Check remaining wager on this page.",
  duplicate: "You already have a withdrawal in progress.",
  insufficient: "Your available balance does not cover that amount.",
};

const REVIEW_MSG: Record<string, string> = {
  missing: "That submission is gone.",
  already_reviewed: "This submission was already reviewed.",
  reason_required: "Write a short rejection reason.",
  bad_decision: "Choose approve or reject.",
  duplicate_reward: "This reward was already credited.",
};

const ACT_MSG: Record<string, string> = {
  missing: "That withdrawal is gone.",
  bad_status: "That withdrawal is not in a state for this action.",
  utr_required: "Enter the payment reference or UTR (at least 4 characters).",
  bad_action: "Unknown action.",
};

function stamp(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value ?? "");
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function stringList(value: unknown, max: number, maxLen: number): string[] {
  const out: string[] = [];
  for (const item of asArray(value)) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > maxLen) continue;
    out.push(trimmed);
    if (out.length >= max) break;
  }
  return out;
}

function qrList(value: unknown): string[] {
  return stringList(value, 5, 450000).filter((item) => item.startsWith("data:image/") || /^https?:\/\//.test(item));
}

export async function ensureDepositSlotColumns(sql: Sql) {
  await sql`alter table platform_settings add column if not exists deposit_qr text`;
  await sql`alter table platform_settings add column if not exists deposit_upis jsonb not null default '[]'::jsonb`;
  await sql`alter table platform_settings add column if not exists deposit_qrs jsonb not null default '[]'::jsonb`;
  await sql`alter table deposits add column if not exists paid_upi text`;
}

function readSettings(row: {
  site_name: string;
  min_withdraw_cents: number;
  max_withdraw_cents: number;
  registration_open: boolean;
  maintenance_mode: boolean;
  categories: unknown;
  payment_methods: unknown;
  deposit_upi: string;
  deposit_payee: string;
  deposit_qr?: string | null;
  deposit_upis?: unknown;
  deposit_qrs?: unknown;
  support_telegram: string;
}): Settings {
  const fromList = stringList(row.deposit_upis, 5, 80);
  const depositUpis = fromList.length > 0 ? fromList : row.deposit_upi?.trim() ? [row.deposit_upi.trim()] : [];
  const fromQr = qrList(row.deposit_qrs);
  const legacyQr = typeof row.deposit_qr === "string" ? row.deposit_qr : "";
  const depositQrs = fromQr.length > 0 ? fromQr : legacyQr ? [legacyQr] : [];
  return {
    siteName: row.site_name,
    minWithdrawCents: Number(row.min_withdraw_cents),
    maxWithdrawCents: Number(row.max_withdraw_cents),
    registrationOpen: Boolean(row.registration_open),
    maintenanceMode: Boolean(row.maintenance_mode),
    categories: asArray(row.categories).filter((c): c is CategoryId => CATS.includes(c as CategoryId)),
    paymentMethods: asArray(row.payment_methods).filter((m): m is MethodId => METHODS.includes(m as MethodId)),
    depositUpi: depositUpis[0] ?? "",
    depositPayee: row.deposit_payee,
    depositQr: depositQrs[0] ?? "",
    depositUpis,
    depositQrs,
    supportTelegram: row.support_telegram,
  };
}

async function loadSettings(sql: Sql): Promise<Settings> {
  try {
    await ensureDepositSlotColumns(sql);
  } catch {
    /* preview DB may already be migrating */
  }
  const rows = await sql<{
    site_name: string;
    min_withdraw_cents: number;
    max_withdraw_cents: number;
    registration_open: boolean;
    maintenance_mode: boolean;
    categories: unknown;
    payment_methods: unknown;
    deposit_upi: string;
    deposit_payee: string;
    deposit_qr: string | null;
    deposit_upis: unknown;
    deposit_qrs: unknown;
    support_telegram: string;
  }>`select site_name, min_withdraw_cents, max_withdraw_cents, registration_open, maintenance_mode, categories, payment_methods, deposit_upi, deposit_payee, coalesce(deposit_qr, '') as deposit_qr, coalesce(deposit_upis, '[]'::jsonb) as deposit_upis, coalesce(deposit_qrs, '[]'::jsonb) as deposit_qrs, support_telegram from platform_settings where id = 1`;
  if (!rows[0]) throw new Error("Platform settings are missing.");
  return readSettings(rows[0]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function text(value: unknown, min: number, max: number, label: string): string {
  if (typeof value !== "string") throw new Error(`${label} is required.`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) throw new Error(`${label} must be ${min}–${max} characters.`);
  return trimmed;
}

function optionalText(value: unknown, max: number): string | null {
  if (value == null || typeof value !== "string") return value == null ? null : (() => { throw new Error("Invalid text."); })();
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) throw new Error("That field is too long.");
  return trimmed;
}

function imageValue(value: unknown, allowSvg: boolean): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new Error("Invalid image.");
  if (value.length > 450000) throw new Error("That image is too large.");
  const okRaster = /^data:image\/(jpeg|png|webp);base64,/.test(value);
  const okSvg = allowSvg && value.trim().startsWith("<svg") && value.includes("</svg>");
  if (!okRaster && !okSvg) throw new Error("Use a JPEG, PNG, WebP, or SVG.");
  return value;
}

async function assertActive(sql: Sql, userId: string) {
  const rows = await sql<{ status: string }>`select status from profiles where user_id = ${userId}`;
  if (!rows[0]) throw new Error("Your profile is not ready yet.");
  if (rows[0].status !== "active") throw new Error("Your account is suspended.");
}

async function requireAdmin(sql: Sql, userId: string) {
  const rows = await sql<{ role: string; status: string; is_owner: boolean }>`
    select role, status, coalesce(is_owner, false) as is_owner from profiles where user_id = ${userId}
  `;
  if (!rows[0] || rows[0].role !== "admin") throw new Error("Admins only.");
  if (rows[0].status === "suspended") throw new Error("Your account is suspended.");
  // Secondary admins must have an active admin_permissions row
  if (!rows[0].is_owner) {
    const ap = await sql<{ status: string }>`
      select status from admin_permissions where user_id = ${userId}
    `;
    if (!ap[0] || ap[0].status !== "active") {
      throw new Error("Secondary admin access is suspended or not configured.");
    }
  }
}

/** Require a specific permission. Owners always pass. */
export async function requireAdminPerm(sql: Sql, userId: string, perm: string) {
  await requireAdmin(sql, userId);
  const rows = await sql<{ is_owner: boolean; perms: Record<string, boolean> | null; perm_status: string | null }>`
    select p.is_owner, ap.permissions as perms, ap.status as perm_status
    from profiles p
    left join admin_permissions ap on ap.user_id = p.user_id
    where p.user_id = ${userId}
  `;
  const row = rows[0];
  if (!row) throw new Error("Admins only.");
  if (row.is_owner) return;
  if (row.perm_status !== "active") throw new Error("Secondary admin access is suspended.");
  if (!row.perms || row.perms[perm] !== true) {
    throw new Error(`Missing required admin permission: ${perm}`);
  }
}

type ProfileRow = {
  display_name: string;
  avatar_data: string | null;
  role: "user" | "admin";
  status: "active" | "suspended";
  is_owner: boolean;
};

export const getMe = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Me> => {
    const sql = await getSql();
    await pruneUserNotifications(sql, context.userId, 5);
    const people = await sql<{
      email: string;
      email_verified: boolean;
      registered_at: unknown;
      name: string;
    }>`
      select "email" as email, "emailVerified" as email_verified, "createdAt" as registered_at, "name" as name
      from "user" where "id" = ${context.userId}
    `;
    let person = people[0];
    if (!person && context.userId === "dev-user") {
      await sql`
        insert into "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
        values (${context.userId}, 'Auric Player', 'player@auric.local', true, now(), now())
        on conflict ("id") do nothing
      `;
      const again = await sql<{
        email: string;
        email_verified: boolean;
        registered_at: unknown;
        name: string;
      }>`
        select "email" as email, "emailVerified" as email_verified, "createdAt" as registered_at, "name" as name
        from "user" where "id" = ${context.userId}
      `;
      person = again[0];
    }
    if (!person) throw new Error("Account not found.");
    const settings = await loadSettings(sql);
    let profiles = await sql<ProfileRow>`
      select display_name, avatar_data, role, status, coalesce(is_owner, false) as is_owner from profiles where user_id = ${context.userId}
    `;
    if (!profiles[0]) {
      const existing = await sql<{ n: number }>`select count(*)::int as n from profiles`;
      if (!settings.registrationOpen && Number(existing[0]?.n ?? 0) > 0) return { blocked: "registration_closed" };
      await sql`
        insert into profiles (user_id, display_name, role)
        values (${context.userId}, ${person.name || "Member"}, 'user')
        on conflict (user_id) do nothing
      `;
      await sql`insert into wallets (user_id) values (${context.userId}) on conflict (user_id) do nothing`;
      await sql`
        update profiles set role = 'admin', is_owner = true
        where user_id = ${context.userId}
          and not exists (select 1 from profiles where role = 'admin' and user_id <> ${context.userId})
      `;
      profiles = await sql<ProfileRow>`
        select display_name, avatar_data, role, status, coalesce(is_owner, false) as is_owner from profiles where user_id = ${context.userId}
      `;
    }
    // Existing sole admin → promote to Owner (covers installs before is_owner existed)
    await sql`
      update profiles set is_owner = true
      where user_id = ${context.userId}
        and role = 'admin'
        and status = 'active'
        and coalesce(is_owner, false) = false
        and not exists (
          select 1 from profiles where is_owner = true and user_id <> ${context.userId}
        )
    `;
    profiles = await sql<ProfileRow>`
      select display_name, avatar_data, role, status, coalesce(is_owner, false) as is_owner from profiles where user_id = ${context.userId}
    `;
    const profile = profiles[0];
    if (!profile) throw new Error("Could not open your profile.");
    const wallets = await sql<WalletSnap & Record<string, number>>`
      select available_cents, pending_cents, earned_cents, withdrawn_cents, coalesce(wager_remaining_cents, 0)::int as wager_remaining_cents from wallets where user_id = ${context.userId}
    `;
    const wallet = wallets[0];
    const counts = await sql<{
      approved: number;
      rejected: number;
      pending: number;
      withdrawals: number;
      unread: number;
    }>`
      select
        (select count(*) from submissions where user_id = ${context.userId} and status = 'approved') as approved,
        (select count(*) from submissions where user_id = ${context.userId} and status = 'rejected') as rejected,
        (select count(*) from submissions where user_id = ${context.userId} and status = 'pending') as pending,
        (select count(*) from withdrawals where user_id = ${context.userId}) as withdrawals,
        (select count(*) from notifications where user_id = ${context.userId} and read = false) as unread
    `;
    const c = counts[0];
    const isOwner = Boolean(profile.is_owner) && profile.role === "admin";
    let permissions: Record<string, boolean> | null = null;
    let isSecondaryAdmin = false;
    if (profile.role === "admin" && !isOwner) {
      const apRows = await sql<{ permissions: Record<string, boolean> | null; status: string }>`
        select permissions, status from admin_permissions where user_id = ${context.userId}
      `;
      const ap = apRows[0];
      isSecondaryAdmin = Boolean(ap && ap.status === "active");
      permissions = isSecondaryAdmin ? (ap?.permissions ?? {}) : {};
      // If suspended secondary admin, treat as non-admin for client
      if (ap && ap.status !== "active") {
        // keep role admin but no permissions — UI will deny
        permissions = {};
        isSecondaryAdmin = false;
      }
    }

    return {
      blocked: null,
      userId: context.userId,
      email: person.email,
      emailVerified: Boolean(person.email_verified),
      registeredAt: stamp(person.registered_at),
      name: profile.display_name,
      avatar: profile.avatar_data,
      role: profile.role,
      status: profile.status,
      isOwner,
      permissions,
      isSecondaryAdmin,
      wallet: {
        availableCents: Number(wallet?.available_cents ?? 0),
        pendingCents: Number(wallet?.pending_cents ?? 0),
        earnedCents: Number(wallet?.earned_cents ?? 0),
        withdrawnCents: Number(wallet?.withdrawn_cents ?? 0),
        wagerRemainingCents: Number((wallet as { wager_remaining_cents?: number } | undefined)?.wager_remaining_cents ?? 0),
      },
      approvedCount: Number(c?.approved ?? 0),
      rejectedCount: Number(c?.rejected ?? 0),
      pendingCount: Number(c?.pending ?? 0),
      withdrawalCount: Number(c?.withdrawals ?? 0),
      unread: Number(c?.unread ?? 0),
      settings,
    };
  });

type TaskRow = {
  id: string;
  category: CategoryId;
  title: string;
  description: string;
  instructions: string;
  reward_cents: number;
  contact_number: string | null;
  external_link: string | null;
  has_image: boolean;
  starts_at: string;
  deadline: string;
  active: boolean;
  my_status: "pending" | "approved" | "rejected" | null;
  meta?: unknown;
};

function toCard(row: TaskRow): TaskCard {
  const meta = readMeta(row.meta);
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    description: row.description,
    instructions: row.instructions,
    rewardCents: Number(row.reward_cents),
    contactNumber: row.contact_number,
    externalLink: row.external_link,
    hasImage: row.has_image === true,
    startsAt: row.starts_at,
    deadline: row.deadline,
    active: Boolean(row.active),
    myStatus: row.my_status,
    ...meta,
  };
}

const TASK_COLS = `
  t.id, t.category, t.title, t.description, t.instructions, t.reward_cents,
  t.contact_number, t.external_link, (t.image_data is not null) as has_image,
  to_char(t.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as starts_at,
  to_char(t.deadline at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as deadline,
  t.active, coalesce(t.meta, '{}'::jsonb) as meta
`;

export const listTasks = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((category: unknown): CategoryId | "all" => {
    if (category === "all") return "all";
    if (typeof category === "string" && CATS.includes(category as CategoryId)) return category as CategoryId;
    throw new Error("Unknown category.");
  })
  .handler(async ({ context, data: category }) => {
    const sql = await getSql();
    await ensureTaskMeta(sql);
    await ensureWorkCategories(sql);
    const settings = await loadSettings(sql);
    const rows = await sql<TaskRow>`
      select t.id, t.category, t.title, t.description, t.instructions, t.reward_cents,
        t.contact_number, t.external_link, (t.image_data is not null) as has_image,
        to_char(t.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as starts_at,
        to_char(t.deadline at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as deadline,
        t.active, s.status as my_status
      from tasks t
      left join submissions s on s.task_id = t.id and s.user_id = ${context.userId}
      where t.active = true
  and not exists (
    select 1
    from task_completions c
    where c.user_id = ${context.userId}
      and c.task_id = t.id
  )
order by t.deadline asc
    `;
    return rows
      .filter((row) => settings.categories.includes(row.category) && (category === "all" || row.category === category))
      .map(toCard);
  });

export const getTask = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((id: unknown) => text(id, 1, 80, "Task"))
  .handler(async ({ context, data: id }): Promise<TaskDetail> => {
    const sql = await getSql();
    const rows = await sql.query<TaskRow & { image_data: string | null; proof_note: string | null; proof_url: string | null; rejection_reason: string | null }>(
      `select ${TASK_COLS}, s.status as my_status, t.image_data, s.proof_note, s.proof_url, s.rejection_reason
       from tasks t
       left join submissions s on s.task_id = t.id and s.user_id = $2
       where t.id = $1
  and not exists (
    select 1
    from task_completions c
    where c.user_id = $2
      and c.task_id = t.id
  )`,
      [id, context.userId],
    );
    const row = rows[0];
    if (!row || !row.active) throw new Error("Task not found.");
    return { ...toCard(row), imageData: row.image_data, proofNote: row.proof_note, proofUrl: row.proof_url, rejectionReason: row.rejection_reason };
  });

export const submitTask = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) throw new Error("Invalid submission.");
    const url = optionalText(input.url, 500);
    if (url && !/^https?:\/\//i.test(url)) throw new Error("Proof link must start with http:// or https://");
    return {
      taskId: text(input.taskId, 1, 80, "Task"),
      note: optionalText(input.note, 2000),
      url,
      image: imageValue(input.image, false),
      image2: imageValue(input.image2, false),
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    await ensureTaskMeta(sql);
    await ensureWorkCategories(sql);
    const id = crypto.randomUUID();
    const rows = await sql<{ result: string }>`
      select submit_proof(${id}, ${context.userId}, ${data.taskId}, ${data.note}, ${data.url}, ${data.image}) as result
    `;
    const code = rows[0]?.result ?? "error";
    if (code !== "ok") throw new Error(SUBMIT_MSG[code] ?? "Could not submit.");
    if (data.image2) {
      await sql`update submissions set proof_image_2 = ${data.image2} where id = ${id}`;
    }
    return { ok: true as const };
  });

export const listActivity = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const ledger = await sql<{ id: string; kind: string; amount_cents: number; note: string | null; created_at: string }>`
      select id, kind, amount_cents, note, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from ledger where user_id = ${context.userId} order by created_at desc limit 40
    `;
    const withdrawals = await sql<{
      id: string; amount_cents: number; method: string; upi_id: string | null; account_holder: string | null;
      bank_name: string | null; account_number: string | null; ifsc: string | null; status: string;
      note: string | null; utr: string | null; created_at: string;
    }>`
      select id, amount_cents, method, upi_id, account_holder, bank_name, account_number, ifsc, status, note, utr,
        to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from withdrawals where user_id = ${context.userId} order by created_at desc limit 10
    `;
    return {
      ledger: ledger.map((row) => ({ id: row.id, kind: row.kind, amountCents: Number(row.amount_cents), note: row.note, createdAt: row.created_at })),
      withdrawals: withdrawals.map((row) => ({
        id: row.id, amountCents: Number(row.amount_cents), method: row.method, upiId: row.upi_id,
        accountHolder: row.account_holder, bankName: row.bank_name, accountNumber: row.account_number,
        ifsc: row.ifsc, status: row.status, note: row.note, utr: row.utr, createdAt: row.created_at,
      })),
    };
  });

const MIN_DEPOSIT_BEFORE_WITHDRAW_CENTS = 10000;

export const requestWithdrawal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) throw new Error("Invalid withdrawal.");
    const method = input.method === "bank" || input.method === "upi" ? input.method : null;
    if (!method) throw new Error("Choose UPI or bank transfer.");
    const rupees = Number(input.amount);
    if (!Number.isFinite(rupees) || rupees <= 0) throw new Error("Enter an amount.");
    return {
      amountCents: Math.round(rupees * 100),
      method,
      upiId: optionalText(input.upiId, 80),
      accountHolder: optionalText(input.accountHolder, 80),
      bankName: optionalText(input.bankName, 80),
      accountNumber: optionalText(input.accountNumber, 30),
      ifsc: optionalText(input.ifsc, 20)?.toUpperCase() ?? null,
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    if (data.method === "upi" && data.upiId && !/^[\w.-]{2,}@[\w.-]{2,}$/.test(data.upiId)) throw new Error("That UPI ID does not look right.");
    if (data.method === "bank" && data.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(data.ifsc)) throw new Error("IFSC should look like HDFC0001234.");
    const dep = await sql<{ total: number }>`
      select coalesce(sum(amount_cents), 0)::int as total
      from deposits where user_id = ${context.userId} and status = 'approved'
    `;
    if (Number(dep[0]?.total ?? 0) < MIN_DEPOSIT_BEFORE_WITHDRAW_CENTS) {
      throw new Error(WITHDRAW_MSG.deposit_required);
    }
    const id = crypto.randomUUID();
    const rows = await sql<{ result: string }>`
      select request_withdrawal(${id}, ${context.userId}, ${data.amountCents}, ${data.method}, ${data.upiId}, ${data.accountHolder}, ${data.bankName}, ${data.accountNumber}, ${data.ifsc}) as result
    `;
    const code = rows[0]?.result ?? "error";
    if (code !== "ok") throw new Error(WITHDRAW_MSG[code] ?? "Could not request withdrawal.");
    return { ok: true as const };
  });

export const updateProfile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) throw new Error("Invalid profile.");
    return { name: text(input.name, 2, 80, "Name"), avatar: imageValue(input.avatar, false), clearAvatar: input.clearAvatar === true };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await assertActive(sql, context.userId);
    if (data.clearAvatar) {
      await sql`update profiles set display_name = ${data.name}, avatar_data = null where user_id = ${context.userId}`;
    } else if (data.avatar) {
      await sql`update profiles set display_name = ${data.name}, avatar_data = ${data.avatar} where user_id = ${context.userId}`;
    } else {
      await sql`update profiles set display_name = ${data.name} where user_id = ${context.userId}`;
    }
    await sql`update "user" set "name" = ${data.name}, "updatedAt" = now() where "id" = ${context.userId}`;
    return { ok: true as const };
  });

export const listNotifications = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    // Keep only the newest 5 notifications in the database
    await pruneUserNotifications(sql, context.userId, 5);
    const rows = await sql<{ id: string; title: string; body: string; read: boolean; created_at: string }>`
      select id, title, body, read, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from notifications where user_id = ${context.userId} order by created_at desc limit 5
    `;
    return rows.map((row) => ({ id: row.id, title: row.title, body: row.body, read: Boolean(row.read), createdAt: row.created_at }));
  });

export const markNotificationsRead = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await sql`update notifications set read = true where user_id = ${context.userId} and read = false`;
    return { ok: true as const };
  });

export const requestPasswordHelp = createServerFn({ method: "POST" })
  .validator((email: unknown) => {
    if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Error("Enter the email on the account.");
    return email.trim().toLowerCase();
  })
  .handler(async ({ data: email }) => {
    const sql = await getSql();
    const users = await sql<{ id: string }>`select "id" as id from "user" where lower("email") = ${email} limit 1`;
    const user = users[0];
    if (user) {
      const admins = await sql<{ user_id: string }>`select user_id from profiles where role = 'admin' and status = 'active'`;
      for (const admin of admins) {
        await sql`
          insert into notifications (id, user_id, title, body) values (
            ${`pw-${user.id.slice(0, 8)}-${admin.user_id.slice(0, 6)}-${Date.now()}`},
            ${admin.user_id}, 'Password help requested',
            ${`${email} asked for a temporary password. Set one from Manage users if the request is genuine.`}
          )
        `;
      }
    }
    return { ok: true as const };
  });

export type AdminOverview = {
  users: number; activeUsers: number; tasks: number; submissions: number; pendingApprovals: number;
  approvedTasks: number; pendingWithdrawals: number; paidCents: number; creditedCents: number;
  byCategory: { category: string; count: number }[];
};

export const adminOverview = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<AdminOverview> => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    const rows = await sql<{
      users: number; active_users: number; tasks: number; submissions: number; pending_approvals: number;
      approved_tasks: number; pending_withdrawals: number; paid_cents: number; credited_cents: number;
    }>`
      select
        (select count(*) from profiles) as users,
        (select count(*) from profiles where status = 'active') as active_users,
        (select count(*) from tasks) as tasks,
        (select count(*) from submissions) as submissions,
        (select count(*) from submissions where status = 'pending') as pending_approvals,
        (select count(*) from submissions where status = 'approved') as approved_tasks,
        (select count(*) from withdrawals where status in ('pending','approved','processing')) as pending_withdrawals,
        (select coalesce(sum(amount_cents), 0) from withdrawals where status = 'paid') as paid_cents,
        (select coalesce(sum(amount_cents), 0) from ledger where kind = 'credit') as credited_cents
    `;
    const byCategory = await sql<{ category: string; count: number }>`select category, count(*) as count from tasks group by category order by category`;
    const row = rows[0];
    return {
      users: Number(row?.users ?? 0), activeUsers: Number(row?.active_users ?? 0), tasks: Number(row?.tasks ?? 0),
      submissions: Number(row?.submissions ?? 0), pendingApprovals: Number(row?.pending_approvals ?? 0),
      approvedTasks: Number(row?.approved_tasks ?? 0), pendingWithdrawals: Number(row?.pending_withdrawals ?? 0),
      paidCents: Number(row?.paid_cents ?? 0), creditedCents: Number(row?.credited_cents ?? 0),
      byCategory: byCategory.map((c) => ({ category: c.category, count: Number(c.count) })),
    };
  });

export type AdminTask = TaskCard & { imageData: string | null; createdAt: string };

export const adminListTasks = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "work_tasks");
    const rows = await sql<TaskRow & { image_data: string | null; created_at: string }>`
      select t.id, t.category, t.title, t.description, t.instructions, t.reward_cents,
        t.contact_number, t.external_link, (t.image_data is not null) as has_image, t.image_data,
        to_char(t.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as starts_at,
        to_char(t.deadline at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as deadline,
        t.active, null::text as my_status,
        to_char(t.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from tasks t order by t.created_at desc
    `;
    return rows.map((row) => ({ ...toCard(row), imageData: row.image_data, createdAt: row.created_at }));
  });

export const adminSaveTask = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) throw new Error("Invalid task.");
    if (typeof input.category !== "string" || !CATS.includes(input.category as CategoryId)) throw new Error("Pick a category.");
    const reward = Number(input.rewardRupees);
    if (!Number.isFinite(reward) || reward <= 0 || reward > 100000) throw new Error("Enter a reward between ₹1 and ₹100,000.");
    const starts = text(input.startsAt, 4, 40, "Start");
    const deadline = text(input.deadline, 4, 40, "Deadline");
    if (Number.isNaN(new Date(starts).getTime()) || Number.isNaN(new Date(deadline).getTime())) throw new Error("Start and deadline must be real dates.");
    if (new Date(deadline).getTime() <= new Date(starts).getTime()) throw new Error("Deadline must be after the start.");
    const link = optionalText(input.externalLink, 500);
    if (link && !/^https?:\/\//i.test(link)) throw new Error("Link must start with http:// or https://");
    const imageMode = input.imageMode === "replace" || input.imageMode === "clear" ? input.imageMode : "keep";
    return {
      id: optionalText(input.id, 80),
      category: input.category as CategoryId,
      title: text(input.title, 3, 120, "Title"),
      description: text(input.description, 3, 2000, "Description"),
      instructions: text(input.instructions, 3, 4000, "Instructions"),
      rewardCents: Math.round(reward * 100),
      contactNumber: optionalText(input.contactNumber, 20),
      externalLink: link,
      processText: optionalText(input.processText, 4000) || "",
      campaignLink: optionalText(input.campaignLink, 500) || "",
      formLink: optionalText(input.formLink, 500) || "",
      extraLink: optionalText(input.extraLink, 500) || "",
      extraLinkTitle: optionalText(input.extraLinkTitle, 80) || "",
      importantNote: optionalText(input.importantNote, 2000) || "",
      youtubeUrl: optionalText(input.youtubeUrl, 500) || "",
      imageMode,
      imageData: imageMode === "replace" ? imageValue(input.imageData, true) : null,
      startsAt: new Date(starts).toISOString(),
      deadline: new Date(deadline).toISOString(),
      active: input.active !== false,
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "work_tasks");
    await ensureTaskMeta(sql);
    await ensureWorkCategories(sql);
    const metaJson = JSON.stringify({
      processText: data.processText || "",
      campaignLink: data.campaignLink || "",
      formLink: data.formLink || "",
      extraLink: data.extraLink || "",
      extraLinkTitle: data.extraLinkTitle || "",
      importantNote: data.importantNote || "",
      youtubeUrl: data.youtubeUrl || "",
    });
    if (data.imageMode === "replace" && !data.imageData) throw new Error("Choose an image.");
    if (data.id) {
      const existing = await sql<{ id: string }>`select id from tasks where id = ${data.id}`;
      if (!existing[0]) throw new Error("Task not found.");
      if (data.imageMode === "replace") {
        await sql`update tasks set category=${data.category}, title=${data.title}, description=${data.description}, instructions=${data.instructions}, reward_cents=${data.rewardCents}, contact_number=${data.contactNumber}, external_link=${data.externalLink}, image_data=${data.imageData}, starts_at=${data.startsAt}, deadline=${data.deadline}, active=${data.active}, updated_at=now() where id=${data.id}`;
      } else if (data.imageMode === "clear") {
        await sql`update tasks set category=${data.category}, title=${data.title}, description=${data.description}, instructions=${data.instructions}, reward_cents=${data.rewardCents}, contact_number=${data.contactNumber}, external_link=${data.externalLink}, image_data=null, starts_at=${data.startsAt}, deadline=${data.deadline}, active=${data.active}, updated_at=now() where id=${data.id}`;
      } else {
        await sql`update tasks set category=${data.category}, title=${data.title}, description=${data.description}, instructions=${data.instructions}, reward_cents=${data.rewardCents}, contact_number=${data.contactNumber}, external_link=${data.externalLink}, starts_at=${data.startsAt}, deadline=${data.deadline}, active=${data.active}, updated_at=now() where id=${data.id}`;
      }
      await sql`update tasks set meta = ${metaJson}::jsonb where id = ${data.id}`;
      return { id: data.id };
    }
    const id = `task-${crypto.randomUUID().slice(0, 8)}`;
    await sql`
      insert into tasks (id, category, title, description, instructions, reward_cents, contact_number, external_link, image_data, starts_at, deadline, active, created_by)
      values (${id}, ${data.category}, ${data.title}, ${data.description}, ${data.instructions}, ${data.rewardCents}, ${data.contactNumber}, ${data.externalLink}, ${data.imageData}, ${data.startsAt}, ${data.deadline}, ${data.active}, ${context.userId})
    `;
    await sql`update tasks set meta = ${metaJson}::jsonb where id = ${id}`;
    return { id };
  });

export const adminDeleteTask = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((id: unknown) => text(id, 1, 80, "Task"))
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "work_tasks");
    const subs = await sql<{ n: number }>`select count(*)::int as n from submissions where task_id = ${id}`;
    if (Number(subs[0]?.n ?? 0) > 0) {
      await sql`update tasks set active = false, updated_at = now() where id = ${id}`;
      return { mode: "deactivated" as const };
    }
    await sql`delete from tasks where id = ${id}`;
    return { mode: "deleted" as const };
  });

export const adminListSubmissions = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const status = isRecord(input) && typeof input.status === "string" ? input.status : "pending";
    const query = isRecord(input) && typeof input.query === "string" ? input.query.trim().slice(0, 80) : "";
    if (!["pending", "approved", "rejected", "all"].includes(status)) throw new Error("Unknown filter.");
    return { status, query };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "work_tasks");
    const rows = await sql.query<{
      id: string; taskId: string; taskTitle: string; category: string; userId: string; userName: string; email: string;
      rewardCents: number; status: string; proofNote: string | null; proofUrl: string | null; has_image: boolean;
      rejectionReason: string | null; created_at: string;
    }>(
      `select s.id, s.task_id as "taskId", t.title as "taskTitle", t.category, s.user_id as "userId",
              p.display_name as "userName", u."email" as email, s.reward_cents as "rewardCents", s.status,
              s.proof_note as "proofNote", s.proof_url as "proofUrl", (s.proof_image is not null) as has_image,
              s.rejection_reason as "rejectionReason",
              to_char(s.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
       from submissions s
       join tasks t on t.id = s.task_id
       join profiles p on p.user_id = s.user_id
       join "user" u on u."id" = s.user_id
       where ($1 = 'all' or s.status = $1)
         and ($2 = '' or s.user_id ilike '%' || $2 || '%' or u."email" ilike '%' || $2 || '%' or p.display_name ilike '%' || $2 || '%')
       order by s.created_at desc limit 80`,
      [data.status, data.query],
    );
    return rows.map((row) => ({
      id: row.id, taskId: row.taskId, taskTitle: row.taskTitle, category: row.category, userId: row.userId,
      userName: row.userName, email: row.email, rewardCents: Number(row.rewardCents), status: row.status,
      proofNote: row.proofNote, proofUrl: row.proofUrl, hasImage: Boolean(row.has_image),
      rejectionReason: row.rejectionReason, createdAt: row.created_at,
    }));
  });

export const adminProof = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((id: unknown) => text(id, 1, 80, "Submission"))
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "work_tasks");
    const rows = await sql<{ proof_image: string | null }>`select proof_image from submissions where id = ${id}`;
    return { image: rows[0]?.proof_image ?? null };
  });

export const adminReview = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) throw new Error("Invalid review.");
    const decision = input.decision === "approved" || input.decision === "rejected" ? input.decision : null;
    if (!decision) throw new Error("Choose approve or reject.");
    return { id: text(input.id, 1, 80, "Submission"), decision, reason: optionalText(input.reason, 500) ?? "" };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "work_tasks");
    const rows = await sql<{ result: string }>`select review_submission(${data.id}, ${context.userId}, ${data.decision}, ${data.reason}) as result`;
    const code = rows[0]?.result ?? "error";
    if (code !== "ok") throw new Error(REVIEW_MSG[code] ?? "Could not review.");
    await sql`
      insert into admin_audit (id, admin_id, action, target_id, detail)
      values (
        ${crypto.randomUUID()},
        ${context.userId},
        ${data.decision === "approved" ? "approve_submission" : "reject_submission"},
        ${data.id},
        ${data.reason || (data.decision === "approved" ? "Work task approved" : "Work task rejected")}
      )
    `;
    return { ok: true as const };
  });

export const adminListWithdrawals = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((query: unknown) => (typeof query === "string" ? query.trim().slice(0, 80) : ""))
  .handler(async ({ context, data: query }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "withdraw");
    const rows = await sql.query<{
      id: string; user_id: string; user_name: string; email: string; amount_cents: number; method: string;
      upi_id: string | null; account_holder: string | null; bank_name: string | null; account_number: string | null;
      ifsc: string | null; status: string; note: string | null; utr: string | null; created_at: string;
    }>(
      `select w.id, w.user_id, p.display_name as user_name, u."email" as email, w.amount_cents, w.method,
              w.upi_id, w.account_holder, w.bank_name, w.account_number, w.ifsc, w.status, w.note, w.utr,
              to_char(w.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
       from withdrawals w
       join profiles p on p.user_id = w.user_id
       join "user" u on u."id" = w.user_id
       where ($1 = '' or w.user_id ilike '%' || $1 || '%' or u."email" ilike '%' || $1 || '%' or p.display_name ilike '%' || $1 || '%')
       order by w.created_at desc limit 80`,
      [query],
    );
    return rows.map((row) => ({
      id: row.id, userId: row.user_id, userName: row.user_name, email: row.email, amountCents: Number(row.amount_cents),
      method: row.method, upiId: row.upi_id, accountHolder: row.account_holder, bankName: row.bank_name,
      accountNumber: row.account_number, ifsc: row.ifsc, status: row.status, note: row.note, utr: row.utr, createdAt: row.created_at,
    }));
  });

export const adminActWithdrawal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) throw new Error("Invalid action.");
    const action = input.action;
    if (action !== "approve" && action !== "processing" && action !== "paid" && action !== "reject") throw new Error("Unknown action.");
    return { id: text(input.id, 1, 80, "Withdrawal"), action, note: optionalText(input.note, 400) ?? "", utr: optionalText(input.utr, 40) ?? "" };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "withdraw");
    const rows = await sql<{ result: string }>`select act_withdrawal(${data.id}, ${context.userId}, ${data.action}, ${data.note}, ${data.utr}) as result`;
    const code = rows[0]?.result ?? "error";
    if (code !== "ok") throw new Error(ACT_MSG[code] ?? "Could not update withdrawal.");
    const detail = [data.action, data.note, data.utr ? `UTR ${data.utr}` : ""].filter(Boolean).join(" · ");
    await sql`
      insert into admin_audit (id, admin_id, action, target_id, detail)
      values (
        ${crypto.randomUUID()},
        ${context.userId},
        ${`withdrawal_${data.action}`},
        ${data.id},
        ${detail || data.action}
      )
    `;
    return { ok: true as const };
  });

export type AdminUser = {
  userId: string; name: string; email: string; emailVerified: boolean; role: string; status: string;
  registeredAt: string; availableCents: number; earnedCents: number; wagerRemainingCents: number;
};

export const adminSearchUsers = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((query: unknown) => (typeof query === "string" ? query.trim().slice(0, 80) : ""))
  .handler(async ({ context, data: query }): Promise<AdminUser[]> => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    // Owner always; secondary needs bonus or transactions permission to look up players
    const gate = await sql<{ is_owner: boolean; perms: Record<string, boolean> | null; perm_status: string | null }>`
      select p.is_owner, ap.permissions as perms, ap.status as perm_status
      from profiles p
      left join admin_permissions ap on ap.user_id = p.user_id
      where p.user_id = ${context.userId}
    `;
    const g = gate[0];
    if (!g?.is_owner) {
      if (g?.perm_status !== "active") throw new Error("Secondary admin access is suspended.");
      const ok = Boolean(g.perms && (g.perms.bonus === true || g.perms.transactions === true || g.perms.withdraw === true || g.perms.deposit === true));
      if (!ok) throw new Error("Missing required admin permission: bonus");
    }
    const rows = await sql.query<{
      user_id: string; name: string; email: string; email_verified: boolean; role: string; status: string;
      registered_at: string; available_cents: number; earned_cents: number;
    }>(
      `select p.user_id, p.display_name as name, u."email" as email, u."emailVerified" as email_verified,
              p.role, p.status, to_char(u."createdAt" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as registered_at,
              w.available_cents, w.earned_cents, coalesce(w.wager_remaining_cents, 0)::int as wager_remaining_cents
       from profiles p
       join "user" u on u."id" = p.user_id
       join wallets w on w.user_id = p.user_id
       where ($1 = '' or p.user_id ilike '%' || $1 || '%' or u."email" ilike '%' || $1 || '%' or p.display_name ilike '%' || $1 || '%')
       order by u."createdAt" desc limit 50`,
      [query],
    );
    return rows.map((row) => ({
      userId: row.user_id, name: row.name, email: row.email, emailVerified: Boolean(row.email_verified),
      role: row.role, status: row.status, registeredAt: row.registered_at,
      availableCents: Number(row.available_cents), earnedCents: Number(row.earned_cents), wagerRemainingCents: Number(row.wager_remaining_cents ?? 0),
    }));
  });

export const adminUserDetail = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((userId: unknown) => text(userId, 1, 80, "User"))
  .handler(async ({ context, data: userId }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    const _ownerRows = await sql<{ is_owner: boolean }>`select coalesce(is_owner,false) as is_owner from profiles where user_id = ${context.userId}`;
    if (!_ownerRows[0]?.is_owner) throw new Error("Only the Main Admin (Owner) can perform this action.");
    const found = await sql<{
      user_id: string; name: string; email: string; email_verified: boolean; role: string; status: string;
      registered_at: string; available_cents: number; earned_cents: number;
    }>`
      select p.user_id, p.display_name as name, u."email" as email, u."emailVerified" as email_verified, p.role, p.status,
        to_char(u."createdAt" at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as registered_at,
        w.available_cents, w.earned_cents, coalesce(w.wager_remaining_cents, 0)::int as wager_remaining_cents
      from profiles p join "user" u on u."id" = p.user_id join wallets w on w.user_id = p.user_id
      where p.user_id = ${userId}
    `;
    const row = found[0];
    if (!row) throw new Error("User not found.");
    const user: AdminUser = {
      userId: row.user_id, name: row.name, email: row.email, emailVerified: Boolean(row.email_verified),
      role: row.role, status: row.status, registeredAt: row.registered_at,
      availableCents: Number(row.available_cents), earnedCents: Number(row.earned_cents), wagerRemainingCents: Number(row.wager_remaining_cents ?? 0),
    };
    const tasks = await sql<{ id: string; title: string; status: string; reward_cents: number; created_at: string }>`
      select s.id, t.title, s.status, s.reward_cents, to_char(s.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from submissions s join tasks t on t.id = s.task_id where s.user_id = ${userId} order by s.created_at desc limit 20
    `;
    const withdrawals = await sql<{ id: string; amount_cents: number; status: string; method: string; created_at: string }>`
      select id, amount_cents, status, method, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
      from withdrawals where user_id = ${userId} order by created_at desc limit 20
    `;
    const hasPassword = await sql<{ n: number }>`
      select count(*)::int as n from "account" where "userId" = ${userId} and "providerId" = 'credential' and "password" is not null
    `;
    const reports = await sql<{ id: string; status: string; message: string; accused_user_id: string | null }>`
      select id, status, message, accused_user_id
      from cheat_reports
      where accused_user_id = ${userId} or reporter_id = ${userId}
      order by created_at desc
      limit 20
    `;
    const reason = await sql<{ suspension_reason: string | null }>`
      select suspension_reason from profiles where user_id = ${userId}
    `;
    return {
      user,
      hasPassword: Number(hasPassword[0]?.n ?? 0) > 0,
      suspensionReason: reason[0]?.suspension_reason ?? null,
      tasks: tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, rewardCents: Number(t.reward_cents), createdAt: t.created_at })),
      withdrawals: withdrawals.map((w) => ({ id: w.id, amountCents: Number(w.amount_cents), status: w.status, method: w.method, createdAt: w.created_at })),
      reports: reports.map((report) => ({
        id: report.id,
        status: report.status,
        message: report.message,
        accusedUserId: report.accused_user_id,
      })),
    };
  });

export const adminSetUser = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) throw new Error("Invalid update.");
    return {
      userId: text(input.userId, 1, 80, "User"),
      status: input.status === "active" || input.status === "suspended" ? input.status : null,
      role: input.role === "admin" || input.role === "user" ? input.role : null,
      emailVerified: input.emailVerified === true ? true : input.emailVerified === false ? false : null,
      reason: typeof input.reason === "string" ? input.reason.trim() : "",
      reportId: typeof input.reportId === "string" ? input.reportId.trim() : "",
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    const _ownerRows = await sql<{ is_owner: boolean }>`select coalesce(is_owner,false) as is_owner from profiles where user_id = ${context.userId}`;
    if (!_ownerRows[0]?.is_owner) throw new Error("Only the Main Admin (Owner) can perform this action.");
    if (data.userId === context.userId && (data.role === "user" || data.status === "suspended")) {
      throw new Error("You cannot suspend yourself or remove your own admin role.");
    }
    if (data.status === "suspended") {
      const suspended = await sql<{ suspend_for_evidence: string }>`
        select suspend_for_evidence(${context.userId}, ${data.userId}, ${data.reportId}, ${data.reason}) as suspend_for_evidence
      `;
      const code = suspended[0]?.suspend_for_evidence ?? "missing";
      const messages: Record<string, string> = {
        reason_required: "Write a suspension reason of at least 8 characters.",
        missing_report: "Choose a cheating report.",
        not_verified: "Suspension needs a verified evidence report.",
        wrong_user: "That report is not about this user.",
        self: "You cannot suspend yourself.",
        missing: "User not found.",
      };
      if (code !== "ok") throw new Error(messages[code] ?? "Could not suspend this account.");
    } else if (data.status) {
      await sql`update profiles set status = ${data.status} where user_id = ${data.userId}`;
    }
    if (data.role) {
      if (data.role === "user") {
        const admins = await sql<{ n: number }>`select count(*)::int as n from profiles where role = 'admin' and status = 'active'`;
        const target = await sql<{ role: string }>`select role from profiles where user_id = ${data.userId}`;
        if (target[0]?.role === "admin" && Number(admins[0]?.n ?? 0) <= 1) throw new Error("Keep at least one admin.");
      }
      await sql`update profiles set role = ${data.role} where user_id = ${data.userId}`;
    }
    if (data.emailVerified != null) {
      await sql`update "user" set "emailVerified" = ${data.emailVerified}, "updatedAt" = now() where "id" = ${data.userId}`;
    }
    return { ok: true as const };
  });

export const adminSetPassword = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) throw new Error("Invalid password.");
    return { userId: text(input.userId, 1, 80, "User"), password: text(input.password, 8, 80, "Password") };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    const _ownerRows = await sql<{ is_owner: boolean }>`select coalesce(is_owner,false) as is_owner from profiles where user_id = ${context.userId}`;
    if (!_ownerRows[0]?.is_owner) throw new Error("Only the Main Admin (Owner) can perform this action.");
    const { hashPassword } = await import("better-auth/crypto");
    const hash = await hashPassword(data.password);
    const updated = await sql<{ id: string }>`
      update "account" set "password" = ${hash}, "updatedAt" = now()
      where "userId" = ${data.userId} and "providerId" = 'credential' returning "id" as id
    `;
    if (!updated[0]) throw new Error("This account signs in with Google or X and has no password.");
    await sql`
      insert into notifications (id, user_id, title, body) values (
        ${`pwset-${data.userId.slice(0, 8)}-${Date.now()}`}, ${data.userId},
        'Password updated', 'An admin set a new password on your account. Sign in with email, then change it from your profile.'
      )
    `;
    return { ok: true as const };
  });

export const adminLedger = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((query: unknown) => (typeof query === "string" ? query.trim().slice(0, 80) : ""))
  .handler(async ({ context, data: query }) => {
    const sql = await getSql();
    await requireAdminPerm(sql, context.userId, "transactions");
    const rows = await sql.query<{
      id: string; public_id: string | null; source: string | null; user_id: string; name: string; email: string; kind: string; amount_cents: number; note: string | null; ref_type: string | null; created_at: string;
    }>(
      `select l.id, l.public_id, l.source, l.user_id, coalesce(p.display_name, 'Member') as name, coalesce(u."email", '') as email,
              l.kind, l.amount_cents, l.note, l.ref_type, to_char(l.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at
       from ledger l
       left join profiles p on p.user_id = l.user_id
       left join "user" u on u."id" = l.user_id
       where ($1 = '' or l.user_id ilike '%' || $1 || '%' or l.public_id ilike '%' || $1 || '%' or u."email" ilike '%' || $1 || '%' or p.display_name ilike '%' || $1 || '%')
       order by l.created_at desc limit 80`,
      [query],
    );
    return rows.map((row) => ({
      id: row.public_id || row.id,
      userId: row.user_id,
      name: row.name,
      email: row.email,
      kind: row.kind,
      source: row.source,
      refType: row.ref_type,
      amountCents: Number(row.amount_cents),
      note: row.note,
      createdAt: row.created_at,
    }));
  });

function parseDepositUpis(list: unknown, fallback: unknown): string[] {
  const raw = Array.isArray(list) ? list : [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.length < 3 || trimmed.length > 80) throw new Error("Each UPI ID must be 3–80 characters.");
    out.push(trimmed);
    if (out.length === 5) break;
  }
  if (out.length > 0) return out;
  return [text(fallback ?? "auric@upi", 3, 80, "Deposit UPI")];
}

function oneQr(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:image/")) return trimmed.slice(0, 450000);
  if (/^https?:\/\//.test(trimmed)) return trimmed.slice(0, 500);
  throw new Error("QR image is invalid.");
}

function parseDepositQrs(list: unknown, fallback: unknown): string[] {
  const raw = Array.isArray(list) ? list : [];
  const out: string[] = [];
  for (const item of raw) {
    const qr = oneQr(item);
    if (!qr) continue;
    out.push(qr);
    if (out.length === 5) break;
  }
  if (out.length > 0 || Array.isArray(list)) return out;
  const single = oneQr(fallback);
  return single ? [single] : [];
}

export const adminSaveSettings = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    if (!isRecord(input)) throw new Error("Invalid settings.");
    const min = Number(input.minRupees);
    const max = Number(input.maxRupees);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min || max > 1000000) throw new Error("Check the withdrawal limits.");
    const categories = asArray(input.categories).filter((c): c is CategoryId => CATS.includes(c as CategoryId));
    const paymentMethods = asArray(input.paymentMethods).filter((m): m is MethodId => METHODS.includes(m as MethodId));
    if (categories.length === 0) throw new Error("Keep at least one task category.");
    if (paymentMethods.length === 0) throw new Error("Keep at least one payment method.");
    return {
      siteName: text(input.siteName, 2, 40, "Site name"),
      minWithdrawCents: Math.round(min * 100),
      maxWithdrawCents: Math.round(max * 100),
      registrationOpen: input.registrationOpen === true,
      maintenanceMode: input.maintenanceMode === true,
      categories,
      paymentMethods,
      depositUpis: parseDepositUpis(input.depositUpis, input.depositUpi),
      depositPayee: text(input.depositPayee ?? "Auric", 2, 80, "Deposit name"),
      depositQrs: parseDepositQrs(input.depositQrs, input.depositQr),
      supportTelegram: text(input.supportTelegram ?? "@Auric_Admin", 2, 40, "Telegram"),
    };
  })
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    const _ownerRows = await sql<{ is_owner: boolean }>`select coalesce(is_owner,false) as is_owner from profiles where user_id = ${context.userId}`;
    if (!_ownerRows[0]?.is_owner) throw new Error("Only the Main Admin (Owner) can perform this action.");
    await ensureDepositSlotColumns(sql);
    const depositUpi = data.depositUpis[0] ?? "";
    const depositQr = data.depositQrs[0] ?? "";
    await sql`
      update platform_settings set
        site_name = ${data.siteName},
        min_withdraw_cents = ${data.minWithdrawCents},
        max_withdraw_cents = ${data.maxWithdrawCents},
        registration_open = ${data.registrationOpen},
        maintenance_mode = ${data.maintenanceMode},
        categories = ${JSON.stringify(data.categories)}::jsonb,
        payment_methods = ${JSON.stringify(data.paymentMethods)}::jsonb,
        deposit_upi = ${depositUpi},
        deposit_payee = ${data.depositPayee},
        deposit_qr = ${depositQr},
        deposit_upis = ${JSON.stringify(data.depositUpis)}::jsonb,
        deposit_qrs = ${JSON.stringify(data.depositQrs)}::jsonb,
        support_telegram = ${data.supportTelegram},
        updated_at = now()
      where id = 1
    `;
    return { ok: true as const };
  });
