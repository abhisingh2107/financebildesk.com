export type CategoryId = "app" | "review" | "yt" | "campaign";

export const CATEGORIES: {
  id: CategoryId;
  label: string;
  blurb: string;
  href: "/apps" | "/reviews" | "/yt" | "/campaign";
}[] = [
  {
    id: "app",
    label: "App tasks",
    blurb: "Install, finish the step, send the screen.",
    href: "/apps",
  },
  {
    id: "review",
    label: "Review tasks",
    blurb: "Original words on the listing, then the link.",
    href: "/reviews",
  },
  {
    id: "yt",
    label: "YT Work",
    blurb: "Watch the YouTube video (2–3 min) and submit proof.",
    href: "/yt",
  },
  {
    id: "campaign",
    label: "Campaign Work",
    blurb: "Open campaign links, fill the form, upload 2 proof screenshots.",
    href: "/campaign",
  },
];

export function inr(cents: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function mediaSrc(data: string | null | undefined): string | null {
  if (!data) return null;
  const trimmed = data.trim();
  if (trimmed.startsWith("<svg")) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

export function submissionLabel(status: string | null): string {
  if (!status) return "Available";
  if (status === "pending") return "Pending verification";
  if (status === "approved") return "Approved";
  if (status === "rejected") return "Rejected";
  return status;
}

export function withdrawalLabel(status: string): string {
  if (status === "pending") return "Pending";
  if (status === "approved") return "Approved";
  if (status === "processing") return "Processing";
  if (status === "paid") return "Paid";
  if (status === "rejected") return "Rejected";
  return status;
}

export function ledgerLabel(kind: string): string {
  const labels: Record<string, string> = {
    credit: "Credit",
    hold: "Reserved",
    refund: "Refund",
    payout: "Paid out",
    debit: "Debit",
    deposit: "Deposit",
    bonus: "Bonus",
    fee: "Fee",
  };
  return labels[kind] ?? kind;
}

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function formatWhenTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export function errText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Try again.";
}

export async function fileToImage(file: File, maxWidth = 960): Promise<string> {
  if (file.type === "image/svg+xml") {
    const text = await file.text();
    if (!text.includes("<svg") || text.length > 200000) {
      throw new Error("Use a smaller SVG.");
    }
    return text;
  }
  const data = await blobToJpeg(file, maxWidth);
  if (data.length > 420000) throw new Error("That image is still too large. Crop it and try again.");
  return data;
}

function blobToJpeg(file: File, maxWidth: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxWidth / Math.max(img.width, 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("Could not read that image."));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.72));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that image."));
    };
    img.src = url;
  });
}
