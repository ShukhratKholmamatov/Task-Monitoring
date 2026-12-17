import * as Dialog from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { FileText, ListChecks, Search, User as UserIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { StatusBadge } from "@/components/task-bits";
import { Avatar, Kbd } from "@/components/ui";
import { api } from "@/lib/api";
import type { Status, UserMini } from "@/lib/types";

interface Results {
  tasks: { code: string; title: string; status: Status; priority: string; executor: UserMini | null }[];
  documents: { code: string; title: string; category: string; registration_number: string }[];
  people: (UserMini & { id: number })[];
}

/** Global search across tasks, documents and people. The API only returns resources the user may see. */
export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    const h = setTimeout(() => setDebounced(q.trim()), 200);
    return () => clearTimeout(h);
  }, [q]);
  useEffect(() => {
    if (!open) {
      setQ("");
      setDebounced("");
    }
  }, [open]);

  const res = useQuery({
    queryKey: ["search", debounced],
    queryFn: () => api.get<Results>("search/", { q: debounced }),
    enabled: debounced.length >= 2,
    placeholderData: (p) => p,
  });

  const flat = useMemo(() => {
    const d = res.data;
    if (!d || debounced.length < 2) return [];
    return [
      ...d.tasks.map((x) => ({ kind: "task" as const, to: `/tasks/${x.code}`, x })),
      ...d.documents.map((x) => ({ kind: "doc" as const, to: `/documents/${x.code}`, x })),
      ...d.people.map((x) => ({ kind: "person" as const, to: `/team/${x.id}`, x })),
    ];
  }, [res.data, debounced]);

  useEffect(() => setActive(0), [flat.length]);

  const go = (to: string) => {
    onClose();
    nav(to);
  };

  const groups: { kind: "task" | "doc" | "person"; label: string; icon: typeof Search }[] = [
    { kind: "task", label: t("search.tasks"), icon: ListChecks },
    { kind: "doc", label: t("search.documents"), icon: FileText },
    { kind: "person", label: t("search.people"), icon: UserIcon },
  ];

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-900/40" />
        <Dialog.Content className="fixed left-1/2 top-[10vh] z-50 w-[calc(100vw-24px)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-surface shadow-pop">
          <Dialog.Title className="sr-only">{t("common.search")}</Dialog.Title>
          <Dialog.Description className="sr-only">{t("header.search")}</Dialog.Description>
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search className="h-4 w-4 text-muted" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, flat.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === "Enter" && flat[active]) {
                  go(flat[active].to);
                }
              }}
              placeholder={t("header.search")}
              className="h-11 flex-1 bg-transparent text-sm outline-none placeholder:text-muted/70"
            />
            <Kbd>Esc</Kbd>
          </div>
          <div className="max-h-[60vh] overflow-y-auto py-1">
            {debounced.length < 2 && <p className="px-4 py-6 text-center text-sm text-muted">{t("search.hint")}</p>}
            {debounced.length >= 2 && res.isFetched && flat.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted">{t("search.noResults")}</p>}
            {groups.map((g) => {
              const items = flat.map((f, i) => ({ ...f, i })).filter((f) => f.kind === g.kind);
              if (!items.length) return null;
              return (
                <div key={g.kind} className="py-1">
                  <div className="flex items-center gap-1.5 px-4 py-1 text-2xs font-semibold uppercase tracking-wide text-muted">
                    <g.icon className="h-3 w-3" />
                    {g.label}
                  </div>
                  {items.map((it) => (
                    <button
                      key={it.to}
                      type="button"
                      onMouseEnter={() => setActive(it.i)}
                      onClick={() => go(it.to)}
                      className={clsx("flex w-full items-center gap-3 px-4 py-1.5 text-left text-sm", active === it.i && "bg-subtle")}
                    >
                      {it.kind === "task" && (
                        <>
                          <span className="w-[104px] shrink-0 font-mono text-2xs text-muted">{it.x.code}</span>
                          <span className="min-w-0 flex-1 truncate">{it.x.title}</span>
                          <StatusBadge status={(it.x as Results["tasks"][0]).status} />
                        </>
                      )}
                      {it.kind === "doc" && (
                        <>
                          <span className="w-[104px] shrink-0 font-mono text-2xs text-muted">{it.x.code}</span>
                          <span className="min-w-0 flex-1 truncate">{it.x.title}</span>
                          <span className="text-2xs text-muted">{(it.x as Results["documents"][0]).registration_number || t(`cat.${(it.x as Results["documents"][0]).category}`)}</span>
                        </>
                      )}
                      {it.kind === "person" && (
                        <>
                          <Avatar user={it.x as UserMini} size={20} />
                          <span className="flex-1 truncate">{(it.x as UserMini).full_name}</span>
                          <span className="text-2xs text-muted">{(it.x as UserMini).position}</span>
                        </>
                      )}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
