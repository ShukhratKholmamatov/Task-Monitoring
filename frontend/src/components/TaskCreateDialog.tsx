import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Paperclip, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import { api, ApiError, errorMessage } from "@/lib/api";
import { useAuth, useUsers } from "@/lib/auth";
import { addDays, fromLocalInput, todayIso } from "@/lib/format";
import type { TaskDetail } from "@/lib/types";
import { RichEditor } from "./RichEditor";
import { MultiUserSelect, PRIORITIES, UserSelect } from "./task-bits";
import { Button, Field, Modal, Toggle, useToast } from "./ui";

export interface TaskDefaults {
  primary_executor?: number | null;
  parent?: string;
  due?: string; // YYYY-MM-DD
  title?: string;
}

const schema = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().optional(),
  primary_executor: z.number().nullable(),
  due_at: z.string().optional(),
  priority: z.enum(["urgent", "high", "normal", "low"]),
  additional_executors: z.array(z.number()),
  supervisor: z.number().nullable(),
  approver: z.number().nullable(),
  watchers: z.array(z.number()),
  task_type: z.enum(["one_time", "recurring", "permanent"]),
  frequency: z.enum(["daily", "weekly", "monthly", "quarterly", "annually", "custom_days"]),
  interval: z.coerce.number().int().min(1).max(365),
  end_date: z.string().optional(),
  checkpoint_frequency: z.string().optional(),
  visibility: z.enum(["division", "participants", "restricted"]),
  requires_approval: z.boolean(),
  reminders_enabled: z.boolean(),
  checklist: z.string().optional(),
  category: z.string().max(80).optional(),
  labels: z.string().optional(),
  start_date: z.string().optional(),
  estimate_hours: z.string().optional(),
  dependencies: z.string().optional(),
});
type FormValues = z.infer<typeof schema>;

export function TaskCreateDialog({ open, onClose, defaults }: { open: boolean; onClose: () => void; defaults?: TaskDefaults }) {
  const { t } = useTranslation();
  const { me, isDirector } = useAuth();
  const users = useUsers();
  const qc = useQueryClient();
  const nav = useNavigate();
  const toast = useToast();
  const [advanced, setAdvanced] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const initial = (): FormValues => ({
    title: defaults?.title ?? "",
    description: "",
    primary_executor: defaults?.primary_executor !== undefined ? defaults.primary_executor : isDirector ? null : me.id,
    due_at: defaults?.due ? `${defaults.due}T18:00` : `${addDays(todayIso(), 3)}T18:00`,
    priority: "normal",
    additional_executors: [],
    supervisor: null,
    approver: null,
    watchers: [],
    task_type: "one_time",
    frequency: "weekly",
    interval: 1,
    end_date: "",
    checkpoint_frequency: "monthly",
    visibility: "division",
    requires_approval: true,
    reminders_enabled: true,
    checklist: "",
    category: "",
    labels: "",
    start_date: "",
    estimate_hours: "",
    dependencies: "",
  });

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: initial() });
  const { register, handleSubmit, control, watch, reset, setError, formState } = form;

  useEffect(() => {
    if (open) {
      reset(initial());
      setFiles([]);
      setAdvanced(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const type = watch("task_type");

  const create = useMutation({
    mutationFn: async ({ v, draft }: { v: FormValues; draft: boolean }) => {
      const payload: Record<string, unknown> = {
        title: v.title,
        description: v.description ?? "",
        primary_executor: v.primary_executor,
        due_at: v.task_type === "permanent" && !v.due_at ? null : fromLocalInput(v.due_at ?? ""),
        priority: v.priority,
        additional_executors: v.additional_executors,
        supervisor: v.supervisor,
        approver: v.approver,
        watchers: v.watchers,
        task_type: v.task_type,
        visibility: v.visibility,
        requires_approval: v.requires_approval,
        reminders_enabled: v.reminders_enabled,
        checklist: (v.checklist ?? "").split("\n").map((s) => s.trim()).filter(Boolean),
        category: v.category ?? "",
        labels: (v.labels ?? "").split(",").map((s) => s.trim()).filter(Boolean),
        start_date: v.start_date || null,
        estimate_hours: v.estimate_hours ? Number(v.estimate_hours) : null,
        as_draft: draft,
      };
      if (defaults?.parent) payload.parent = defaults.parent;
      if (v.task_type === "recurring") {
        payload.recurrence = { frequency: v.frequency, interval: v.interval, end_date: v.end_date || null };
      }
      if (v.task_type === "permanent") payload.checkpoint_frequency = v.checkpoint_frequency || "monthly";
      const deps = (v.dependencies ?? "").split(/[\s,]+/).filter(Boolean);
      const task = await api.post<TaskDetail>("tasks/", payload);
      for (const code of deps) {
        await api.post(`tasks/${task.code}/dependencies/`, { depends_on: code.toUpperCase() }).catch(() => undefined);
      }
      for (const f of files) {
        const fd = new FormData();
        fd.append("file", f);
        fd.append("task", task.code);
        fd.append("kind", "supporting");
        await api.upload("documents/", fd);
      }
      return task;
    },
    onSuccess: (task) => {
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast(t("task.created", { code: task.code }));
      onClose();
      nav(`/tasks/${task.code}`);
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        for (const [k, msg] of Object.entries(e.fields)) {
          if (k in schema.shape) setError(k as keyof FormValues, { message: msg });
        }
      }
      toast(errorMessage(e, t("state.saveFailed")), "error");
    },
  });

  const submit = (draft: boolean) => handleSubmit((v) => create.mutate({ v, draft }))();
  const err = (k: keyof FormValues) => (formState.errors[k]?.message ? String(formState.errors[k]?.message) || t("common.required") : undefined);

  return (
    <Modal
      open={open}
      onClose={onClose}
      width="max-w-2xl"
      title={defaults?.parent ? `${t("task.addSubtask")} · ${defaults.parent}` : t("header.newTask")}
      footer={
        <>
          <span className="mr-auto hidden text-xs text-muted sm:inline">{t("common.ctrlEnter")}</span>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={() => submit(true)} disabled={create.isPending}>
            {t("task.saveDraft")}
          </Button>
          <Button variant="primary" onClick={() => submit(false)} loading={create.isPending}>
            {t("common.create")}
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit(false);
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            submit(false);
          }
        }}
      >
        <Field label={t("task.title")} error={formState.errors.title && t("common.required")} htmlFor="t-title">
          <input id="t-title" autoFocus className="input h-9 text-base" placeholder={t("task.titlePh")} {...register("title")} />
        </Field>
        <Field label={t("task.description")}>
          <Controller
            control={control}
            name="description"
            render={({ field }) => (
              <RichEditor value={field.value ?? ""} onChange={field.onChange} users={users.data} placeholder={t("task.descriptionPh")} onSubmit={() => submit(false)} />
            )}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("task.executor")} error={err("primary_executor")} htmlFor="t-exec">
            <Controller control={control} name="primary_executor" render={({ field }) => <UserSelect id="t-exec" value={field.value} onChange={field.onChange} />} />
          </Field>
          <Field label={t("task.deadline")} error={err("due_at")} htmlFor="t-due">
            <input id="t-due" type="datetime-local" className="input" {...register("due_at")} />
          </Field>
          <Field label={t("task.priority")} htmlFor="t-prio">
            <select id="t-prio" className="input" {...register("priority")}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(`priority.${p}`)}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <button type="button" onClick={() => setAdvanced((a) => !a)} className="inline-flex items-center gap-1 text-sm font-medium text-accent">
          {advanced ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          {t("task.advanced")}
        </button>

        {advanced && (
          <div className="space-y-3 rounded border border-line bg-subtle/50 p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("task.additionalExecutors")}>
                <Controller control={control} name="additional_executors" render={({ field }) => <MultiUserSelect value={field.value} onChange={field.onChange} />} />
              </Field>
              <Field label={t("task.supervisor")} htmlFor="t-sup">
                <Controller control={control} name="supervisor" render={({ field }) => <UserSelect id="t-sup" value={field.value} onChange={field.onChange} />} />
              </Field>
              <Field label={t("task.approver")} hint={t("team.director")} htmlFor="t-appr">
                <Controller control={control} name="approver" render={({ field }) => <UserSelect id="t-appr" value={field.value} onChange={field.onChange} emptyLabel={t("team.director")} />} />
              </Field>
              <Field label={t("task.watchers")}>
                <Controller control={control} name="watchers" render={({ field }) => <MultiUserSelect value={field.value} onChange={field.onChange} />} />
              </Field>
              <Field label={t("task.type")} htmlFor="t-type">
                <select id="t-type" className="input" {...register("task_type")}>
                  {(["one_time", "recurring", "permanent"] as const).map((x) => (
                    <option key={x} value={x}>
                      {t(`type.${x}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("task.visibility")} htmlFor="t-vis" hint={t(`visibility.hint.${watch("visibility")}`)}>
                <select id="t-vis" className="input" {...register("visibility")}>
                  {(["division", "participants", "restricted"] as const).map((x) => (
                    <option key={x} value={x}>
                      {t(`visibility.${x}`)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {type === "recurring" && (
              <div className="grid gap-3 rounded border border-line bg-surface p-3 sm:grid-cols-3">
                <Field label={t("task.frequency")} htmlFor="t-freq">
                  <select id="t-freq" className="input" {...register("frequency")}>
                    {(["daily", "weekly", "monthly", "quarterly", "annually", "custom_days"] as const).map((f) => (
                      <option key={f} value={f}>
                        {t(`freq.${f}`)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t("task.interval")} htmlFor="t-int">
                  <input id="t-int" type="number" min={1} max={365} className="input" {...register("interval")} />
                </Field>
                <Field label={`${t("task.endDate")} (${t("common.optional")})`} htmlFor="t-end">
                  <input id="t-end" type="date" className="input" {...register("end_date")} />
                </Field>
              </div>
            )}
            {type === "permanent" && (
              <Field label={t("task.checkpointFreq")} htmlFor="t-cp" className="sm:w-1/2">
                <select id="t-cp" className="input" {...register("checkpoint_frequency")}>
                  {(["weekly", "monthly", "quarterly"] as const).map((f) => (
                    <option key={f} value={f}>
                      {t(`freq.${f}`)}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            <Field label={t("task.checklist")} hint={t("task.checklistHint")} htmlFor="t-cl">
              <textarea id="t-cl" rows={3} className="input" placeholder={t("task.checklistAdd")} {...register("checklist")} />
            </Field>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={t("task.startDate")} htmlFor="t-start">
                <input id="t-start" type="date" className="input" {...register("start_date")} />
              </Field>
              <Field label={t("task.category")} htmlFor="t-cat">
                <input id="t-cat" className="input" {...register("category")} />
              </Field>
              <Field label={t("task.estimate")} htmlFor="t-est">
                <input id="t-est" type="number" step="0.5" min={0} className="input" {...register("estimate_hours")} />
              </Field>
              <Field label={t("task.labels")} hint={t("doc.tagsHint")} htmlFor="t-labels">
                <input id="t-labels" className="input" {...register("labels")} />
              </Field>
              <Field label={t("task.dependencies")} hint="TRK-2026-00001" htmlFor="t-deps">
                <input id="t-deps" className="input font-mono" {...register("dependencies")} />
              </Field>
            </div>

            <div className="flex flex-col gap-2">
              <Controller
                control={control}
                name="requires_approval"
                render={({ field }) => <Toggle checked={field.value} onChange={field.onChange} label={<span>{t("task.requiresApproval")} <span className="text-xs text-muted">— {t("task.requiresApprovalHint")}</span></span>} />}
              />
              <Controller control={control} name="reminders_enabled" render={({ field }) => <Toggle checked={field.value} onChange={field.onChange} label={t("task.remindersOn")} />} />
            </div>

            <div>
              <span className="label">{t("task.supportingDocs")}</span>
              <div className="flex flex-wrap items-center gap-2">
                {files.map((f, i) => (
                  <span key={i} className="inline-flex items-center gap-1 rounded border border-line bg-surface px-2 py-0.5 text-xs">
                    {f.name}
                    <button type="button" aria-label={t("common.delete")} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <Button size="sm" icon={<Paperclip className="h-3.5 w-3.5" />} onClick={() => fileInput.current?.click()}>
                  {t("common.add")}
                </Button>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    setFiles((x) => [...x, ...Array.from(e.target.files ?? [])]);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}
