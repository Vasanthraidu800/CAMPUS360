import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Compass,
  Eye,
  EyeOff,
  GraduationCap,
  MapPin,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";
import { getRoleLandingPath, type UserRole } from "../types/auth";
import { Button, Input, LanguageSwitcher, Spinner } from "../components/ui";
import { campusHero } from "../assets/campusHero";

const ROLE_TILES: Record<UserRole, { icon: typeof GraduationCap; tile: string }> = {
  student: { icon: GraduationCap, tile: "icon-tile-royal" },
  faculty: { icon: BookOpen, tile: "icon-tile-emerald" },
  management: { icon: Briefcase, tile: "icon-tile-gold" },
  admin: { icon: ShieldCheck, tile: "icon-tile-orange" },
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

const HIGHLIGHTS = [
  {
    icon: GraduationCap,
    title: "Smart Academic Management",
    desc: "Live attendance analytics, timetables, assignments, and grades.",
  },
  {
    icon: Compass,
    title: "Intelligent Campus Navigation",
    desc: "Step-free indoor routing and QR-anchored wayfinding across blocks.",
  },
  {
    icon: Sparkles,
    title: "Connected Learning Experience",
    desc: "Grounded AI assistant, official circulars, and campus services.",
  },
];

export function LoginPage() {
  const { t } = useTranslation();
  const { user, login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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
    <div className="grid min-h-screen w-full grid-cols-1 bg-[#F4F6FA] lg:grid-cols-12">
      {/* LEFT: Cinematic University Campus Hero */}
      <section className="relative flex min-h-[260px] flex-col justify-between overflow-hidden bg-[#0B1F3A] px-6 py-7 text-white sm:px-10 lg:col-span-7 lg:min-h-screen lg:px-14 lg:py-12">
        <img
          src={campusHero}
          alt="Modern university campus courtyard at golden hour"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        {/* Elegant Deep Navy Gradient Overlay */}
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(155deg, rgba(11,31,58,0.88) 0%, rgba(11,31,58,0.44) 45%, rgba(11,31,58,0.92) 100%)",
          }}
        />

        {/* Top Branding */}
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#1D4ED8] to-[#2563EB] text-white shadow-[0_8px_24px_rgba(29,78,216,0.45)] ring-1 ring-white/25">
              <MapPin className="h-5 w-5" />
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-[#F5B700] ring-2 ring-[#0B1F3A]"
              />
            </div>
            <div>
              <p className="text-lg font-bold tracking-tight text-white">
                {t("brand.name")}
              </p>
              <p className="text-xs font-medium text-[#CBD5E1]">
                {t("brand.tagline")}
              </p>
            </div>
          </div>
          <div className="lg:hidden">
            <LanguageSwitcher variant="dark" />
          </div>
        </div>

        {/* Bottom Headline & 3 Highlights */}
        <div className="relative z-10 mt-10 max-w-2xl space-y-6 lg:mt-0">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#F5B700]/40 bg-[#F5B700]/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#FDE68A] backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-[#F5B700]" />
              Smart Campus Management Platform
            </span>
            <h1 className="text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-4xl xl:text-[46px]">
              One Campus. Infinite Possibilities.
            </h1>
            <p className="max-w-lg text-sm leading-relaxed text-[#E2E8F0] sm:text-base">
              Your entire campus experience, intelligently connected.
            </p>
          </div>

          <div className="hidden grid-cols-1 gap-3 sm:grid-cols-3 lg:grid">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="glass-dark rounded-2xl p-4 transition-transform duration-200 hover:-translate-y-0.5"
                >
                  <div className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5B700]/18 text-[#F5B700]">
                    <Icon className="h-[18px] w-[18px]" />
                  </div>
                  <p className="text-xs font-bold text-white leading-snug">
                    {item.title}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#CBD5E1]">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* RIGHT: Elegant Sign-In Card */}
      <section className="flex flex-col justify-between px-5 py-8 sm:px-10 lg:col-span-5 lg:px-12 lg:py-10">
        <div className="hidden justify-end lg:flex">
          <LanguageSwitcher />
        </div>

        <div className="mx-auto my-auto w-full max-w-[440px]">
          <div className="rounded-3xl border border-[#E2E8F0] bg-white p-7 shadow-[0_12px_40px_rgba(11,31,58,0.06)] sm:p-9">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0B1F3A] text-white">
                <MapPin className="h-5 w-5 text-[#F5B700]" />
              </div>
              <span className="text-sm font-bold tracking-tight text-[#0B1F3A]">
                {t("brand.name")}
              </span>
            </div>

            <div className="mt-6">
              <h2 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">
                {t("login.title")}
              </h2>
              <p className="mt-1.5 text-sm text-[#64748B]">
                {t("login.subtitle")}
              </p>
            </div>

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

              {/* Password Field with Visibility Toggle */}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="login-password"
                  className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]"
                >
                  {t("login.passwordLabel")}
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t("login.passwordPlaceholder")}
                    className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2.5 pr-11 text-sm text-[#0B1F3A] placeholder:text-[#94A3B8] transition-all hover:border-[#94A3B8] focus-visible:border-[#1D4ED8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/25"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0B1F3A] transition-colors cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-sm font-medium text-[#991B1B]"
                >
                  {error}
                </div>
              )}

              <Button
                type="submit"
                disabled={submitting}
                className="w-full bg-gradient-to-r from-[#0B1F3A] to-[#1D4ED8] hover:from-[#0F2A4D] hover:to-[#1E40AF] border-0 py-3 text-sm font-semibold shadow-[0_8px_20px_rgba(11,31,58,0.22)]"
              >
                {submitting ? (
                  <>
                    <Spinner size="sm" />
                    <span>{t("login.signingIn")}</span>
                  </>
                ) : (
                  <>
                    <span>{t("login.submit")}</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </form>

            {/* Existing Quick-Fill Demo Account Selector */}
            <div className="mt-7 border-t border-[#E2E8F0] pt-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#64748B]">
                {t("login.quickFillTitle")}
              </p>
              <p className="mt-0.5 text-xs text-[#64748B]">
                {t("login.quickFillHint")}
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                {DEMO_ACCOUNTS.map((acc) => {
                  const Tile = ROLE_TILES[acc.role];
                  const Icon = Tile.icon;
                  const active = email === acc.email;
                  return (
                    <button
                      key={acc.role}
                      type="button"
                      onClick={() => {
                        setEmail(acc.email);
                        setPassword(acc.password);
                        setError(null);
                      }}
                      className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                        active
                          ? "border-[#1D4ED8] bg-[#EFF6FF] shadow-xs"
                          : "border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#CBD5E1] hover:bg-white"
                      }`}
                    >
                      <span className={`icon-tile !h-8 !w-8 !rounded-lg ${Tile.tile}`}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold text-[#0B1F3A]">
                          {t(`roles.${acc.role}`)}
                        </span>
                        <span className="block truncate text-[10px] text-[#64748B]">
                          {acc.email}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-col items-center gap-2 text-center">
          <Link
            to="/visitor/navigation"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white px-4 py-1.5 text-xs font-semibold text-[#0B1F3A] shadow-xs transition-colors hover:border-[#1D4ED8] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
          >
            <Compass className="h-3.5 w-3.5 text-[#1D4ED8]" />
            <span>{t("navigation.visitorEntryLink")}</span>
          </Link>
          <p className="text-[11px] text-[#64748B]">
            Campus360 · English · తెలుగు · हिन्दी
          </p>
        </div>
      </section>
    </div>
  );
}
