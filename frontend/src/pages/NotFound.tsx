import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/ui";

export default function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="card">
      <EmptyState
        title={t("state.notFound")}
        hint={t("state.notFoundHint")}
        action={
          <Link to="/dashboard" className="link text-sm">
            {t("nav.overview")}
          </Link>
        }
      />
    </div>
  );
}
