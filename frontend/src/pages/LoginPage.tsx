import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MapPin } from "lucide-react";

import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";
import { getRoleLandingPath, type UserRole } from "../types/auth";
import { Button, Input, LanguageSwitcher, ThemeToggle } from "../components/ui";
import { DotGrid } from "../components/effects/DotGrid";

const DEMO_ACCOUNTS: { role: UserRole; email: string; password: string }[] = [
  { role: "student", email: "student@campus360.edu", password: "Student@123" },
  { role: "faculty", email: "faculty@campus360.edu", password: "Faculty@123" },
  {
    role: "management",
    email: "management@campus360.edu",
    password: "Management@123",
  },
  { role: "admin", email: "admin@campus360.edu", password: "Admin@123" },
];

export function LoginPage() {
  const { t } = useTranslation();
  const { user, login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to={getRoleLandingPath(user.role)} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const profile = await login(email.trim(), password);
      navigate(getRoleLandingPath(profile.role), { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(
          err.status === 401 ? t("login.invalidCredentials") : err.detail
        );
      } else {
        setError(t("login.networkError"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-(--bg) text-(--ink)">
      <DotGrid />
      <header className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-9 w-9 items-center justify-center bg-(--accent) text-(--accent-ink)"
            style={{ borderRadius: 2 }}
          >
            <MapPin className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-base font-bold uppercase tracking-tight">
            {t("brand.name")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 items-center gap-12 px-4 py-10 sm:px-6 lg:grid-cols-12">
        <div className="hidden lg:col-span-7 lg:block">
          <p className="micro-label">{t("landing.kicker")}</p>
          <p className="display-type mt-6 text-[6rem] xl:text-[7.5rem]">
            Campus
            <span className="text-(--accent)">360</span>
          </p>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-(--ink-2)">
            {t("landing.sub")}
          </p>
        </div>

        <div className="w-full max-w-md lg:col-span-5 lg:justify-self-end">
          <div
            className="border border-(--line) bg-(--surface) p-6 sm:p-8"
            style={{ borderRadius: 2 }}
          >
            <p className="micro-label">{t("brand.tagline")}</p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight">
              {t("login.title")}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-(--ink-2)">
              {t("login.subtitle")}
            </p>

            <form onSubmit={handleSubmit} className="mt-7 space-y-5">
              <Input
                label={t("login.emailLabel")}
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("login.emailPlaceholder")}
              />
              <Input
                label={t("login.passwordLabel")}
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("login.passwordPlaceholder")}
              />

              {error && (
                <div
                  role="alert"
                  className="border border-[#EF4444]/40 bg-[color-mix(in_srgb,#B91C1C_18%,transparent)] px-3.5 py-2.5 text-sm font-medium text-(--danger-text)"
                  style={{ borderRadius: 2 }}
                >
                  {error}
                </div>
              )}

              <Button type="submit" disabled={submitting} className="w-full py-3">
                {submitting ? t("login.signingIn") : t("login.submit")}
              </Button>
            </form>

            <div className="mt-7 border-t border-(--line) pt-5">
              <p className="micro-label">{t("login.quickFillTitle")}</p>
              <p className="mt-1.5 text-xs text-(--muted)">
                {t("login.quickFillHint")}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {DEMO_ACCOUNTS.map((acc, i) => (
                  <Button
                    key={acc.role}
                    type="button"
                    variant="ghost"
                    className="justify-start px-3 py-2 text-xs"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword(acc.password);
                      setError(null);
                    }}
                  >
                    <span className="font-mono text-[10px] tracking-widest text-(--muted)">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    {t(`roles.${acc.role}`)}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>

    </div>
  );
}
