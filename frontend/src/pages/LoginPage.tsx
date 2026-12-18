import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MapPin } from "lucide-react";

import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";
import { getRoleLandingPath, type UserRole } from "../types/auth";
import { Button, Card, Input, LanguageSwitcher } from "../components/ui";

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
    <div className="flex min-h-screen flex-col justify-between bg-[#F8F7F4] px-4 py-6 sm:px-6">
      <header className="mx-auto flex w-full max-w-md items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0B1F3A] text-[#F59E0B]">
            <MapPin className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-[#0B1F3A]">{t("brand.name")}</p>
            <p className="text-xs text-[#334155]">{t("brand.tagline")}</p>
          </div>
        </div>
        <LanguageSwitcher />
      </header>

      <main className="mx-auto my-8 w-full max-w-md">
        <Card className="p-6 sm:p-8">
          <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">
            {t("login.title")}
          </h1>
          <p className="mt-1.5 text-sm text-[#334155]">{t("login.subtitle")}</p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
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
                className="rounded-xl border border-[#EF4444]/40 bg-[#FEE2E2] px-3.5 py-2.5 text-sm font-medium text-[#991B1B]"
              >
                {error}
              </div>
            )}

            <Button
              type="submit"
              disabled={submitting}
              className="w-full"
            >
              {submitting ? t("login.signingIn") : t("login.submit")}
            </Button>
          </form>

          <div className="mt-6 border-t border-[#0B1F3A]/10 pt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#334155]">
              {t("login.quickFillTitle")}
            </p>
            <p className="mt-0.5 text-xs text-[#475569]">
              {t("login.quickFillHint")}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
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
                  {t(`roles.${acc.role}`)}
                </Button>
              ))}
            </div>
          </div>
        </Card>
      </main>

      <div className="h-4" aria-hidden="true" />
    </div>
  );
}
