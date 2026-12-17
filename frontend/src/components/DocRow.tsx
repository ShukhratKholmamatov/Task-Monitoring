import { FileText, FileSpreadsheet, FileImage, File as FileIcon, Presentation } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { fmtDate, fmtSize } from "@/lib/format";
import type { DocumentListItem } from "@/lib/types";
import { Badge } from "./ui";

export function FileTypeIcon({ name, className = "h-4 w-4" }: { name?: string; className?: string }) {
  const ext = (name ?? "").split(".").pop()?.toLowerCase() ?? "";
  if (["xls", "xlsx", "csv", "ods"].includes(ext)) return <FileSpreadsheet className={`${className} text-success`} />;
  if (["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) return <FileImage className={`${className} text-[#7C3AED]`} />;
  if (["ppt", "pptx", "odp"].includes(ext)) return <Presentation className={`${className} text-warning`} />;
  if (["pdf"].includes(ext)) return <FileText className={`${className} text-danger`} />;
  if (["doc", "docx", "odt", "rtf", "txt"].includes(ext)) return <FileText className={`${className} text-accent`} />;
  return <FileIcon className={`${className} text-muted`} />;
}

export function ApprovalBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  if (status === "none") return null;
  const tone = status === "approved" ? "success" : status === "rejected" ? "danger" : "warning";
  return <Badge tone={tone}>{t(`doc.approval.${status}`)}</Badge>;
}

export function DocRow({ doc }: { doc: DocumentListItem }) {
  const { t } = useTranslation();
  const v = doc.current_version;
  return (
    <Link to={`/documents/${doc.code}`} className="flex items-center gap-2.5 border-b border-line px-3 py-2 last:border-b-0 hover:bg-subtle">
      <FileTypeIcon name={v?.original_name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">{doc.title}</span>
        <span className="block truncate text-2xs text-muted">
          {doc.code} · {t(`cat.${doc.category}`)} · {doc.uploaded_by.full_name} · {fmtDate(doc.created_at)}
          {v ? ` · v${v.number} · ${fmtSize(v.size)}` : ""}
        </span>
      </span>
      {v && <ApprovalBadge status={v.approval_status} />}
    </Link>
  );
}
