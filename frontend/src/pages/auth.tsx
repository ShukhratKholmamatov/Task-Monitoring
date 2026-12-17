import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Button, Field, InlineError } from "@/components/ui";
import { LANG_LABELS, LANGS, setLanguage } from "@/i18n";
import { api, ApiError, ensureCsrf, errorMessage } from "@/lib/api";
import { useMeQuery } from "@/lib/auth";
import type { Lang, Me } from "@/lib/types";

function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  const { t, i18n } = useTranslation();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-bg px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="text-lg font-bold tracking-[0.2em] text-brand">TRACKING</div>
          <p className="mt-1 text-sm text-muted">{t("auth.tagline")}</p>
        </div>
        <div className="card p-5">
          <h1 className="mb-4 text-base font-semibold">{title}</h1>
          {children}
        </div>
        <div className="mt-4 flex justify-center gap-3 text-xs">
          {LANGS.map((l) => (
            <button key={l} type="button" onClick={() => setLanguage(l as Lang)} className={i18n.language === l ? "font-semibold text-fg" : "text-muted hover:text-fg"}>
              {LANG_LABELS[l]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { t } = useTranslation();
  const me = useMeQuery();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [needOtp, setNeedOtp] = useState(false);
  const [error, setError] = useState("");

  const login = useMutation({
    mutationFn: async () => {
      await ensureCsrf(true);
      return api.post<Me & { mfa_required?: boolean }>("auth/login/", { email, password, otp: needOtp ? otp : undefined });
    },
    onSuccess: async (user) => {
      if (user.mfa_required) {
        setNeedOtp(true);
        return;
      }
      setLanguage(user.language);
      qc.setQueryData(["me"], user);
      await ensureCsrf(true); // token rotates on login
      const next = params.get("next");
      nav(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard", { replace: true });
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const code = (e.data as { code?: string })?.code;
        if (e.status === 429 || code === "locked") return setError(t("auth.locked"));
        if (code === "invalid_otp") return setError(e.detail ?? t("auth.invalid"));
        if (e.status === 400 || e.status === 401 || e.status === 403) return setError(t("auth.invalid"));
      }
      setError(errorMessage(e, t("state.offline")));
    },
  });

  if (me.data) return <Navigate to="/dashboard" replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    login.mutate();
  };

  return (
    <AuthLayout title={t("auth.signIn")}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <Field label={t("auth.email")} htmlFor="email">
          <input id="email" type="email" autoComplete="username" required className="input h-9" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </Field>
        <Field label={t("auth.password")} htmlFor="password">
          <input id="password" type="password" autoComplete="current-password" required className="input h-9" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {needOtp && (
          <Field label={t("auth.otp")} hint={t("auth.otpHint")} htmlFor="otp">
            <input id="otp" inputMode="numeric" autoComplete="one-time-code" className="input h-9 tracking-[0.3em]" value={otp} onChange={(e) => setOtp(e.target.value)} autoFocus />
          </Field>
        )}
        <InlineError>{error}</InlineError>
        <Button type="submit" variant="primary" className="h-9 w-full" loading={login.isPending} disabled={!email || !password}>
          {t("auth.signIn")}
        </Button>
        <div className="flex items-center justify-between pt-1 text-xs">
          <Link to="/reset-password" className="link">
            {t("auth.forgot")}
          </Link>
        </div>
        <p className="border-t border-line pt-3 text-xs text-muted">{t("auth.private")}</p>
      </form>
    </AuthLayout>
  );
}

function PasswordPair({ value, onChange }: { value: [string, string]; onChange: (v: [string, string]) => void }) {
  const { t } = useTranslation();
  return (
    <>
      <Field label={t("auth.newPassword")} hint={t("auth.passwordRules")} htmlFor="pw1">
        <input id="pw1" type="password" autoComplete="new-password" className="input h-9" value={value[0]} onChange={(e) => onChange([e.target.value, value[1]])} />
      </Field>
      <Field label={t("auth.repeatPassword")} htmlFor="pw2" error={value[1] && value[0] !== value[1] ? t("auth.passwordsDiffer") : undefined}>
        <input id="pw2" type="password" autoComplete="new-password" className="input h-9" value={value[1]} onChange={(e) => onChange([value[0], e.target.value])} />
      </Field>
    </>
  );
}

export function AcceptInvitePage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [pw, setPw] = useState<[string, string]>(["", ""]);
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const inv = useQuery({
    queryKey: ["invitation", token],
    queryFn: () => api.get<{ email: string; full_name: string; position: string }>("auth/invitation/", { token }),
    retry: false,
    enabled: !!token,
  });
  const accept = useMutation({
    mutationFn: () => api.post("auth/invitation/", { token, password: pw[0], full_name: name ?? inv.data?.full_name, language: localStorage.getItem("tracking.lang") ?? "uz" }),
    onSuccess: () => setDone(true),
    onError: (e) => setError(errorMessage(e, t("state.saveFailed"))),
  });

  if (!token || inv.isError) {
    return (
      <AuthLayout title={t("auth.acceptInvite")}>
        <p className="text-sm text-muted">{t("auth.linkInvalid")}</p>
        <Link to="/login" className="link mt-3 inline-block text-sm">
          {t("auth.signIn")}
        </Link>
      </AuthLayout>
    );
  }
  if (done) {
    return (
      <AuthLayout title={t("auth.welcome")}>
        <p className="text-sm">{t("auth.passwordSet")}</p>
        <Link to="/login" className="mt-4 inline-flex h-9 w-full items-center justify-center rounded bg-brand text-sm font-medium text-white">
          {t("auth.signIn")}
        </Link>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title={t("auth.acceptInvite")}>
      {inv.isLoading ? (
        <p className="text-sm text-muted">{t("common.loading")}</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            accept.mutate();
          }}
        >
          <Field label={t("auth.email")}>
            <input className="input h-9" value={inv.data?.email ?? ""} disabled />
          </Field>
          <Field label={t("auth.fullName")} htmlFor="fn">
            <input id="fn" className="input h-9" value={name ?? inv.data?.full_name ?? ""} onChange={(e) => setName(e.target.value)} />
          </Field>
          <PasswordPair value={pw} onChange={setPw} />
          <InlineError>{error}</InlineError>
          <Button type="submit" variant="primary" className="h-9 w-full" loading={accept.isPending} disabled={!pw[0] || pw[0] !== pw[1]}>
            {t("auth.setPassword")}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get("token");
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [pw, setPw] = useState<[string, string]>(["", ""]);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const request = useMutation({
    mutationFn: () => api.post("auth/password-reset/", { email }),
    onSuccess: () => setSent(true),
    onError: (e) => setError(errorMessage(e, t("state.actionFailed"))),
  });
  const confirm = useMutation({
    mutationFn: () => api.post("auth/password-reset/confirm/", { token, password: pw[0] }),
    onSuccess: () => setDone(true),
    onError: (e) => setError(errorMessage(e, t("auth.linkInvalid"))),
  });

  return (
    <AuthLayout title={t("auth.resetTitle")}>
      {token ? (
        done ? (
          <>
            <p className="text-sm">{t("auth.passwordSet")}</p>
            <Link to="/login" className="link mt-3 inline-block text-sm">
              {t("auth.signIn")}
            </Link>
          </>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              confirm.mutate();
            }}
          >
            <PasswordPair value={pw} onChange={setPw} />
            <InlineError>{error}</InlineError>
            <Button type="submit" variant="primary" className="h-9 w-full" loading={confirm.isPending} disabled={!pw[0] || pw[0] !== pw[1]}>
              {t("auth.setPassword")}
            </Button>
          </form>
        )
      ) : sent ? (
        <p className="text-sm">{t("auth.resetSent")}</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            request.mutate();
          }}
        >
          <Field label={t("auth.email")} htmlFor="remail">
            <input id="remail" type="email" className="input h-9" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <InlineError>{error}</InlineError>
          <Button type="submit" variant="primary" className="h-9 w-full" loading={request.isPending} disabled={!email}>
            {t("auth.resetSend")}
          </Button>
        </form>
      )}
      <Link to="/login" className="mt-4 block text-center text-xs text-muted hover:text-fg">
        ← {t("auth.signIn")}
      </Link>
    </AuthLayout>
  );
}
