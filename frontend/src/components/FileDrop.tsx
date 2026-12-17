import clsx from "clsx";
import { CheckCircle2, UploadCloud, XCircle } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, errorMessage } from "@/lib/api";
import { fmtSize } from "@/lib/format";
import { ProgressBar } from "./ui";

export type UploadState = { name: string; size: number; pct: number; state: "uploading" | "done" | "error"; error?: string };

/**
 * Drag-and-drop multi-file uploader with per-file progress.
 * Each file is POSTed separately as multipart to `path`; `extra` fields are added to every request.
 */
export function FileDrop({
  path,
  extra,
  maxMb = 25,
  onUploaded,
  compact,
  multiple = true,
  label,
}: {
  path: string;
  extra?: Record<string, string>;
  maxMb?: number;
  onUploaded?: (result: unknown) => void;
  compact?: boolean;
  multiple?: boolean;
  label?: string;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [uploads, setUploads] = useState<UploadState[]>([]);

  const upload = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      const key = file.name + file.size + Date.now();
      const set = (patch: Partial<UploadState>) =>
        setUploads((u) => u.map((x) => ((x as UploadState & { key?: string }).key === key ? { ...x, ...patch } : x)));
      setUploads((u) => [...u, { key, name: file.name, size: file.size, pct: 0, state: "uploading" } as UploadState]);
      if (file.size > maxMb * 1024 * 1024) {
        set({ state: "error", error: t("doc.tooLarge", { mb: maxMb }) });
        continue;
      }
      const form = new FormData();
      form.append("file", file);
      for (const [k, v] of Object.entries(extra ?? {})) form.append(k, v);
      try {
        const res = await api.upload(path, form, (pct) => set({ pct }));
        set({ state: "done", pct: 100 });
        onUploaded?.(res);
      } catch (e) {
        set({ state: "error", error: errorMessage(e, t("doc.uploadFailed")) });
      }
    }
  };

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer.files.length) upload(e.dataTransfer.files);
        }}
        className={clsx(
          "flex cursor-pointer items-center justify-center gap-2 rounded border border-dashed text-center transition-colors",
          compact ? "px-3 py-2 text-xs" : "flex-col px-4 py-6 text-sm",
          over ? "border-accent bg-accent/5" : "border-line hover:border-muted/60 hover:bg-subtle",
        )}
      >
        <UploadCloud className={clsx("text-muted", compact ? "h-4 w-4" : "h-6 w-6")} />
        <span>
          <span className="font-medium">{label ?? t("doc.drop")}</span>
          {!compact && <span className="mt-0.5 block text-xs text-muted">{t("doc.dropHint", { mb: maxMb })}</span>}
        </span>
        <input
          ref={input}
          type="file"
          multiple={multiple}
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) upload(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {uploads.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {uploads.map((u, i) => (
            <li key={i} className="text-xs">
              <div className="flex items-center gap-2">
                {u.state === "done" && <CheckCircle2 className="h-3.5 w-3.5 text-success" />}
                {u.state === "error" && <XCircle className="h-3.5 w-3.5 text-danger" />}
                <span className="min-w-0 flex-1 truncate">{u.name}</span>
                <span className="text-muted">{fmtSize(u.size)}</span>
              </div>
              {u.state === "uploading" && <ProgressBar value={u.pct} className="mt-1" />}
              {u.error && <p className="mt-0.5 text-danger">{u.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
