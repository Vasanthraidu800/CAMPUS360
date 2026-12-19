import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowRight, MapPin } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { LanguageSwitcher, ThemeToggle } from "../components/ui";
import { DotGrid } from "../components/effects/DotGrid";
import { BlurText } from "../components/effects/BlurText";
import { DecryptedText } from "../components/effects/DecryptedText";
import { SpotlightCard } from "../components/effects/SpotlightCard";
import { CountUp } from "../components/effects/CountUp";

const FEATURES = [
  { index: "01", titleKey: "landing.feat1Title", bodyKey: "landing.feat1Body" },
  { index: "02", titleKey: "landing.feat2Title", bodyKey: "landing.feat2Body" },
  { index: "03", titleKey: "landing.feat3Title", bodyKey: "landing.feat3Body" },
  { index: "04", titleKey: "landing.feat4Title", bodyKey: "landing.feat4Body" },
];

const STATS = [
  { value: 2, labelKey: "landing.statBuildings" },
  { value: 32, labelKey: "landing.statNodes" },
  { value: 7, labelKey: "landing.statQr" },
  { value: 4, labelKey: "landing.statRoles" },
  { value: 3, labelKey: "landing.statLangs" },
];

const ROLES = [
  "landing.roleStudent",
  "landing.roleFaculty",
  "landing.roleManagement",
  "landing.roleAdmin",
];

export function LandingPage() {
  const { t } = useTranslation();
  const reduced = useReducedMotion();

  const rise = (delay: number) =>
    reduced
      ? {}
      : {
          initial: { opacity: 0, y: 14 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] as const },
        };

  return (
    <div className="min-h-screen bg-(--bg) text-(--ink)">
      {/* ---------- Hero ---------- */}
      <section className="relative flex min-h-svh flex-col overflow-hidden">
        <DotGrid />
        {/* editorial column rules */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 mx-auto hidden w-full max-w-7xl grid-cols-4 px-6 lg:grid">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="border-l border-(--line) opacity-40" />
          ))}
        </div>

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

        <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 pb-10 pt-6 sm:px-6 lg:pb-14">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-(--line) pb-4">
            <DecryptedText text={t("landing.kicker")} className="micro-label" />
            <span className="micro-label hidden sm:block">
              {t("landing.kickerRight")}
            </span>
          </div>

          <div className="mt-auto grid items-end gap-12 pt-16 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <h1 className="display-type text-[13.5vw] sm:text-[11vw] lg:text-[7rem] xl:text-[8.25rem]">
                Campus
                <span className="text-(--accent)">360</span>
              </h1>
              <p className="mt-6 max-w-xl text-2xl font-semibold leading-snug tracking-tight sm:text-3xl">
                <BlurText text={t("landing.headline")} delay={0.25} />
              </p>
              <motion.p
                {...rise(0.55)}
                className="mt-4 max-w-lg text-base leading-relaxed text-(--ink-2)"
              >
                {t("landing.sub")}
              </motion.p>
              <motion.div {...rise(0.7)} className="mt-8 flex flex-wrap gap-3">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 border border-(--btn-bg) bg-(--btn-bg) px-6 py-3 text-sm font-semibold tracking-tight text-(--btn-ink) transition-[background-color,transform] duration-150 hover:bg-(--btn-hover) active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) focus-visible:ring-offset-2 focus-visible:ring-offset-(--bg)"
                  style={{ borderRadius: 2 }}
                >
                  {t("landing.ctaEnter")}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="#how"
                  className="inline-flex items-center gap-2 border border-(--line-strong) px-6 py-3 text-sm font-semibold tracking-tight text-(--ink) transition-colors duration-150 hover:border-(--accent) hover:bg-(--tint) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) focus-visible:ring-offset-2 focus-visible:ring-offset-(--bg)"
                  style={{ borderRadius: 2 }}
                >
                  {t("landing.ctaHow")}
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </a>
              </motion.div>
            </div>

            {/* Feature index — hairline rows, not cards */}
            <motion.nav
              {...rise(0.85)}
              aria-label={t("landing.indexLabel")}
              className="lg:col-span-4"
            >
              <p className="micro-label mb-2">{t("landing.indexLabel")}</p>
              <ul>
                {FEATURES.map((f) => (
                  <li
                    key={f.index}
                    className="group border-t border-(--line) py-3.5 last:border-b"
                  >
                    <div className="flex items-baseline gap-3">
                      <span className="font-mono text-[11px] tracking-widest text-(--muted)">
                        {f.index}
                      </span>
                      <span className="text-base font-semibold tracking-tight transition-transform duration-200 group-hover:translate-x-1">
                        {t(f.titleKey)}
                      </span>
                    </div>
                    <p className="mt-1 pl-8 text-sm leading-relaxed text-(--ink-2)">
                      {t(f.bodyKey)}
                    </p>
                  </li>
                ))}
              </ul>
            </motion.nav>
          </div>
        </div>
      </section>

      {/* ---------- Stats strip ---------- */}
      <section aria-label={t("landing.indexLabel")} className="border-y border-(--line)">
        <div className="mx-auto grid w-full max-w-7xl grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
          {STATS.map((s, i) => (
            <div
              key={s.labelKey}
              className={`px-4 py-6 sm:px-6 ${i > 0 ? "border-l border-(--line)" : ""} ${
                i === 4 ? "col-span-2 border-t border-(--line) sm:col-span-1 lg:border-t-0" : ""
              }`}
            >
              <CountUp
                to={s.value}
                className="block text-4xl font-bold tracking-tight"
              />
              <p className="micro-label mt-1.5">{t(s.labelKey)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ---------- How it works ---------- */}
      <section id="how" className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
        <div className="mb-10 flex items-baseline gap-4">
          <span className="font-mono text-[11px] tracking-widest text-(--muted)">05</span>
          <h2 className="text-3xl font-bold uppercase tracking-tight sm:text-4xl">
            {t("landing.howLabel")}
          </h2>
        </div>
        <div className="grid gap-4 lg:grid-cols-12">
          <SpotlightCard className="p-6 sm:p-8 lg:col-span-7">
            <p className="micro-label">R2 → R1</p>
            <h3 className="mt-3 text-2xl font-semibold tracking-tight">
              {t("landing.how1Title")}
            </h3>
            <p className="mt-3 max-w-xl leading-relaxed text-(--ink-2)">
              {t("landing.how1Body")}
            </p>
          </SpotlightCard>
          <SpotlightCard className="p-6 sm:p-8 lg:col-span-5">
            <p className="micro-label">R4</p>
            <h3 className="mt-3 text-2xl font-semibold tracking-tight">
              {t("landing.how2Title")}
            </h3>
            <p className="mt-3 leading-relaxed text-(--ink-2)">
              {t("landing.how2Body")}
            </p>
          </SpotlightCard>
        </div>

        <div className="mt-16 grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <p className="micro-label">{t("landing.rolesLabel")}</p>
          </div>
          <ul className="lg:col-span-8">
            {ROLES.map((key, i) => (
              <li
                key={key}
                className="flex items-baseline gap-4 border-t border-(--line) py-4 last:border-b"
              >
                <span className="font-mono text-[11px] tracking-widest text-(--muted)">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="text-lg font-medium tracking-tight">{t(key)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------- Footer ---------- */}
      <footer className="border-t border-(--line)">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-6 sm:px-6">
          <p className="micro-label">{t("landing.footerTeam")}</p>
          <p className="micro-label">{t("landing.footerNote")}</p>
          <Link
            to="/login"
            className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight text-(--ink) underline decoration-(--line-strong) underline-offset-4 transition-colors hover:decoration-(--accent) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
          >
            {t("landing.ctaEnter")}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </footer>
    </div>
  );
}
