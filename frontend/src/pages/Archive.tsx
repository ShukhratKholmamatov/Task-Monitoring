import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PageHeader, Tabs } from "@/components/ui";
import { DocumentsList } from "./Documents";
import Tasks from "./Tasks";

export default function ArchivePage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"tasks" | "documents">("tasks");
  return (
    <div>
      <PageHeader title={t("archive.title")} subtitle={t("archive.hint")} />
      <div className="mb-3">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "tasks", label: t("archive.tasks") },
            { value: "documents", label: t("archive.documents") },
          ]}
        />
      </div>
      {tab === "tasks" ? <Tasks archived embedded /> : <DocumentsList archived />}
    </div>
  );
}
