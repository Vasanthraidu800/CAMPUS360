import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookOpen, Briefcase, GraduationCap, MapPin, ShieldCheck } from "lucide-react";

import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";
import { getRoleLandingPath, type UserRole } from "../types/auth";
import { Button, Card, Input, LanguageSwitcher } from "../components/ui";

const ROLE_TILES: Record<UserRole, { icon: typeof GraduationCap; tile: string }> = {
  student: { icon: GraduationCap, tile: "icon-tile-lavender" },
  faculty: { icon: BookOpen, tile: "icon-tile-teal" },
  management: { icon: Briefcase, tile: "icon-tile-blue" },
  admin: { icon: ShieldCheck, tile: "icon-tile-amber" },
};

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
    <div className="flex min-h-screen flex-col bg-[#F7F7FC] px-4 py-6 sm:px-6 lg:px-10">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#5146E5] text-white shadow-[0_4px_14px_rgba(81,70,229,0.3)]">
            <MapPin className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-[#202344]">{t("brand.name")}</p>
            <p className="text-xs text-[#5B5E7A]">{t("brand.tagline")}</p>
          </div>
        </div>
        <LanguageSwitcher />
      </header>

      <main className="mx-auto my-8 grid w-full max-w-5xl flex-1 items-center gap-6 lg:grid-cols-2">
        <Card className="p-6 sm:p-8">
          <h1 className="text-2xl font-bold tracking-tight text-[#202344]">
            {t("login.title")}
          </h1>
          <p className="mt-1.5 text-sm text-[#5B5E7A]">{t("login.subtitle")}</p>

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
        </Card>

        <aside className="hero-student rounded-[18px] border border-[#E4E2F5] p-6 sm:p-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#5B5E7A]">
              {t("login.quickFillTitle")}
            </p>
            <p className="mt-0.5 text-xs text-[#6B6E8A]">
              {t("login.quickFillHint")}
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
              {DEMO_ACCOUNTS.map((acc) => {
                const Tile = ROLE_TILES[acc.role];
                const Icon = Tile.icon;
                return (
                  <button
                    key={acc.role}
                    type="button"
                    className="flex items-center gap-3 rounded-[16px] border border-[#E4E2F5] bg-white p-4 text-left shadow-[0_1px_3px_rgba(32,35,68,0.05)] transition-colors hover:border-[#C9C3FF] hover:bg-[#F4F2FF] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5146E5]"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword(acc.password);
                      setError(null);
                    }}
                  >
                    <span className={`icon-tile ${Tile.tile}`}><Icon className="h-5 w-5" /></span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-[#202344]">{t(`roles.${acc.role}`)}</span>
                      <span className="block truncate text-xs text-[#8A8DA8]">{acc.email}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </main>

      <div className="h-4" aria-hidden="true" />
    </div>
  );
}
