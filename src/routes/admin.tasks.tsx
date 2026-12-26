import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Field, PageHead, SelectInput, TextArea, TextInput } from "@/components/ui";
import { adminDeleteTask, adminListTasks, adminSaveTask, type AdminTask } from "@/lib/earn/api";
import { CATEGORIES, errText, fileToImage, formatWhen, inr, mediaSrc } from "@/lib/earn/format";

export const Route = createFileRoute("/admin/tasks")({
  component: TasksAdmin,
});

function localInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function TasksAdmin() {
  const queryClient = useQueryClient();
  const tasks = useQuery({ queryKey: ["admin", "tasks"], queryFn: () => adminListTasks() });
  const [editing, setEditing] = useState<AdminTask | null>(null);
  const [open, setOpen] = useState(false);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageHead kicker="Admin" title="Manage tasks" lede="Post work, change the reward, or retire a card. Deleting is only allowed before anyone submits." />
        <Button
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          New task
        </Button>
      </div>
      {open ? (
        <TaskForm
          task={editing}
          onClose={() => setOpen(false)}
          onSaved={async () => {
            setOpen(false);
            await queryClient.invalidateQueries({ queryKey: ["admin", "tasks"] });
          }}
        />
      ) : null}
      <div className="mt-4 space-y-3">
        {tasks.data?.map((task) => (
          <article key={task.id} className="rounded-3xl border border-line bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-muted">{task.id} · {task.category}</p>
                <h2 className="font-display text-2xl">{task.title}</h2>
                <p className="mt-1 text-sm text-muted">{task.description}</p>
              </div>
              <p className="font-display text-2xl text-copper tabular-nums">{inr(task.rewardCents)}</p>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge tone={task.active ? "pine" : "copper"}>{task.active ? "Live" : "Inactive"}</Badge>
              <span>Deadline {formatWhen(task.deadline)}</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="quiet"
                onClick={() => {
                  setEditing(task);
                  setOpen(true);
                }}
              >
                Edit
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  void adminDeleteTask({ data: task.id })
                    .then((result) => {
                      toast.success(result.mode === "deleted" ? "Task deleted" : "Task deactivated — submissions already exist");
                      return queryClient.invalidateQueries({ queryKey: ["admin", "tasks"] });
                    })
                    .catch((error) => toast.error(errText(error)));
                }}
              >
                Delete or deactivate
              </Button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function TaskForm({
  task,
  onClose,
  onSaved,
}: {
  task: AdminTask | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [category, setCategory] = useState(task?.category ?? "calling");
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [instructions, setInstructions] = useState(task?.instructions ?? "");
  const [rewardRupees, setRewardRupees] = useState(task ? String(task.rewardCents / 100) : "25");
  const [contactNumber, setContactNumber] = useState(task?.contactNumber ?? "");
  const [externalLink, setExternalLink] = useState(task?.externalLink ?? "");
  const [startsAt, setStartsAt] = useState(task ? localInput(new Date(task.startsAt)) : localInput(new Date()));
  const [deadline, setDeadline] = useState(
    task ? localInput(new Date(task.deadline)) : localInput(new Date(Date.now() + 14 * 86400000)),
  );
  const [active, setActive] = useState(task?.active ?? true);
  const [imageMode, setImageMode] = useState<"keep" | "replace" | "clear">("keep");
  const [imageData, setImageData] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const preview = imageMode === "clear" ? null : mediaSrc(imageData ?? (imageMode === "keep" ? task?.imageData : null));

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await adminSaveTask({
        data: {
          id: task?.id ?? null,
          category,
          title,
          description,
          instructions,
          rewardRupees: Number(rewardRupees),
          contactNumber,
          externalLink,
          imageMode: task ? imageMode : imageData ? "replace" : "keep",
          imageData,
          startsAt,
          deadline,
          active,
        },
      });
      toast.success(task ? "Task updated" : "Task posted");
      await onSaved();
    } catch (error) {
      toast.error(errText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mb-6 space-y-4 rounded-3xl border border-line bg-card p-5" onSubmit={onSubmit}>
      <div className="flex items-center justify-between">
        <h2 className="font-display text-2xl">{task ? "Edit task" : "New task"}</h2>
        <Button type="button" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      <Field label="Category">
        <SelectInput value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
          {CATEGORIES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </SelectInput>
      </Field>
      <Field label="Title">
        <TextInput value={title} onChange={(e) => setTitle(e.target.value)} required />
      </Field>
      <Field label="Description">
        <TextArea value={description} onChange={(e) => setDescription(e.target.value)} required />
      </Field>
      <Field label="Instructions" hint="One step per line.">
        <TextArea value={instructions} onChange={(e) => setInstructions(e.target.value)} required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Reward (₹)">
          <TextInput inputMode="decimal" value={rewardRupees} onChange={(e) => setRewardRupees(e.target.value)} required />
        </Field>
        <Field label="Contact number">
          <TextInput value={contactNumber} onChange={(e) => setContactNumber(e.target.value)} />
        </Field>
        <Field label="Start">
          <TextInput type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
        </Field>
        <Field label="Deadline">
          <TextInput type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} required />
        </Field>
      </div>
      <Field label="External link">
        <TextInput value={externalLink} onChange={(e) => setExternalLink(e.target.value)} placeholder="https://" />
      </Field>
      <Field label="QR or task image">
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/svg+xml"
          className="block w-full text-sm"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            void fileToImage(file)
              .then((data) => {
                setImageData(data);
                setImageMode("replace");
              })
              .catch((error) => toast.error(errText(error)));
          }}
        />
      </Field>
      {preview ? <img src={preview} alt="" className="max-h-40 rounded-2xl border border-line" /> : null}
      {task ? (
        <Button type="button" variant="quiet" onClick={() => setImageMode("clear")}>
          Remove image
        </Button>
      ) : null}
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        Task is live
      </label>
      <Button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save task"}
      </Button>
    </form>
  );
}
