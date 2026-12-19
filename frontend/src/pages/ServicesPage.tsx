import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Building2,
  CheckCircle2,
  Clock,
  Compass,
  FileSearch,
  IndianRupee,
  Phone,
  Search,
  X,
} from "lucide-react";

import { AppShell } from "../components/layout/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Spinner,
} from "../components/ui";
import { api, ApiError } from "../services/api";
import type { ServiceDetail, ServiceListItem } from "../types/services";

export function ServicesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get("q") ?? "";

  const [query, setQuery] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim());
  const [selectedCategory, setSelectedCategory] = useState<string>("__all__");
  const [allCategories, setAllCategories] = useState<string[]>([]);

  const [services, setServices] = useState<ServiceListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ServiceDetail | null>(null);

  // Cache full category list once so search queries never collapse category chips
  useEffect(() => {
    let active = true;
    api
      .get<ServiceListItem[]>("/api/services")
      .then((list) => {
        if (!active) return;
        const set = new Set<string>();
        for (const s of list) {
          if (s.category) set.add(s.category);
        }
        setAllCategories(Array.from(set).sort());
      })
      .catch(() => {
        // Fallback derives from current results below
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const fetchServices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (debouncedQuery) params.set("q", debouncedQuery);
      if (selectedCategory !== "__all__") {
        params.set("category", selectedCategory);
      }
      const qs = params.toString() ? `?${params.toString()}` : "";
      const data = await api.get<ServiceListItem[]>(`/api/services${qs}`);
      setServices(data);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.detail : t("services.loadError")
      );
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, selectedCategory, t]);

  useEffect(() => {
    void fetchServices();
  }, [fetchServices]);

  const categories =
    allCategories.length > 0
      ? allCategories
      : Array.from(new Set(services.map((s) => s.category).filter(Boolean))).sort();

  const filtered = services;

  const openDetail = async (id: string) => {
    setDrawerOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setDetail(null);
    try {
      const data = await api.get<ServiceDetail>(`/api/services/${id}`);
      setDetail(data);
    } catch (err) {
      setDetailError(
        err instanceof ApiError ? err.detail : t("services.detailError")
      );
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <AppShell title={t("routes.services.title")}>
      <div className="space-y-5">
        <p className="text-sm text-[#475569]">
          {t("routes.services.subtitle")}
        </p>

        {/* Search & Category Chips */}
        <div className="space-y-3">
          <div className="relative">
            <label htmlFor="service-search-input" className="sr-only">
              {t("services.searchLabel")}
            </label>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              id="service-search-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("services.searchPlaceholder")}
              className="w-full rounded-xl border border-[#E2E8F0] bg-white py-2.5 pl-10 pr-4 text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedCategory("__all__")}
              aria-pressed={selectedCategory === "__all__"}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                selectedCategory === "__all__"
                  ? "border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-[0_4px_14px_rgba(29,78,216,0.25)]"
                  : "border-[#E2E8F0] bg-white text-[#0B1F3A] hover:bg-[#EFF6FF]"
              }`}
            >
              {t("services.allCategories")}
            </button>
            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  aria-pressed={active}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                    active
                      ? "border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-[0_4px_14px_rgba(29,78,216,0.25)]"
                      : "border-[#E2E8F0] bg-white text-[#0B1F3A] hover:bg-[#EFF6FF]"
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* Loading Skeletons */}
        {loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <Card key={n} className="space-y-3">
                <div className="h-4 w-1/3 rounded-full bg-[#EFF6FF] animate-pulse" />
                <div className="h-5 w-3/4 rounded-full bg-[#EFF6FF] animate-pulse" />
                <div className="h-10 w-full rounded-xl bg-[#EEF2F6] animate-pulse" />
              </Card>
            ))}
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <Card className="flex flex-col items-start gap-3 border-[#DC2626]/40 bg-[#FEF2F2]">
            <p className="text-sm font-medium text-[#991B1B]">{error}</p>
            <Button variant="ghost" onClick={() => void fetchServices()}>
              {t("common.retry")}
            </Button>
          </Card>
        )}

        {/* Empty State */}
        {!loading && !error && filtered.length === 0 && (
          <EmptyState
            icon={<FileSearch className="h-5 w-5" />}
            title={t("services.emptyTitle")}
            description={t("services.emptyDescription")}
          />
        )}

        {/* Card Grid */}
        {!loading && !error && filtered.length > 0 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((svc) => (
              <button
                key={svc.id}
                type="button"
                onClick={() => void openDetail(svc.id)}
                className="text-left rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs transition-all hover:border-[#93C5FD] hover:shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-semibold text-[#0B1F3A]">
                    {svc.name}
                  </h2>
                  <Badge tone="amber">{svc.category}</Badge>
                </div>
                <p className="mt-2 line-clamp-2 text-sm text-[#475569]">
                  {svc.description}
                </p>
                <div className="mt-4 space-y-2 border-t border-[#E2E8F0] pt-3 text-xs text-[#475569]">
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                    <span className="inline-flex items-center gap-1">
                      <IndianRupee className="h-3.5 w-3.5 text-[#0B1F3A]" />
                      <strong>{t("services.feeLabel")}:</strong> {svc.fee}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[#0B1F3A]" />
                      <strong>{t("services.timeLabel")}:</strong>{" "}
                      {svc.processing_time}
                    </span>
                  </div>
                  {svc.office && (
                    <p className="flex items-center gap-1.5 text-[#64748B]">
                      <Building2 className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" />
                      <span className="truncate">
                        {svc.office.name} · {svc.office.building},{" "}
                        {svc.office.floor} ({t("services.room")}{" "}
                        {svc.office.room})
                      </span>
                    </p>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Service Detail Drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="service-drawer-title"
          className="fixed inset-0 z-50 flex justify-end modal-backdrop"
        >
          <div className="flex h-full w-full max-w-lg flex-col bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
              <div className="min-w-0">
                <h2
                  id="service-drawer-title"
                  className="truncate text-lg font-semibold text-[#0B1F3A]"
                >
                  {detail?.name ?? t("routes.services.title")}
                </h2>
                {detail && (
                  <div className="mt-1">
                    <Badge tone="amber">{detail.category}</Badge>
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label={t("common.close")}
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1.5 text-[#0B1F3A] hover:bg-[#EFF6FF] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {detailLoading && (
                <div className="flex items-center gap-2.5 py-8 text-sm text-[#475569]">
                  <Spinner size="sm" />
                  <span>{t("services.detailLoading")}</span>
                </div>
              )}

              {detailError && (
                <p className="text-sm font-medium text-[#B91C1C]">
                  {detailError}
                </p>
              )}

              {detail && (
                <>
                  <p className="text-sm text-[#475569]">{detail.description}</p>

                  <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#F8FAFC] p-3.5 text-xs">
                    <div>
                      <p className="font-semibold text-[#64748B]">
                        {t("services.feeLabel")}
                      </p>
                      <p className="mt-0.5 font-semibold text-[#0B1F3A]">
                        {detail.fee}
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-[#64748B]">
                        {t("services.timeLabel")}
                      </p>
                      <p className="mt-0.5 font-semibold text-[#0B1F3A]">
                        {detail.processing_time}
                      </p>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-[#0B1F3A]">
                      {t("services.requiredDocs")}
                    </h3>
                    <ul className="mt-2 space-y-1.5">
                      {detail.required_documents.map((doc) => (
                        <li
                          key={doc}
                          className="flex items-start gap-2 text-sm text-[#475569]"
                        >
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#166534]" />
                          <span>{doc}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-[#0B1F3A]">
                      {t("services.procedureSteps")}
                    </h3>
                    <ol className="mt-2 space-y-2">
                      {detail.procedure_steps.map((step, idx) => (
                        <li
                          key={step}
                          className="flex items-start gap-2.5 text-sm text-[#475569]"
                        >
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1D4ED8] text-xs font-semibold text-white">
                            {idx + 1}
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>

                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                      {t("services.officeInfo")}
                    </h3>
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-[#0B1F3A]">
                      <Building2 className="h-4 w-4 text-[#1D4ED8]" />
                      <span>{detail.office.name}</span>
                    </p>
                    <p className="text-xs text-[#475569]">
                      {detail.office.building} · {detail.office.floor} ·{" "}
                      {t("services.room")} {detail.office.room}
                    </p>
                    <p className="text-xs text-[#475569]">
                      {t("services.timings")}: {detail.office.timings}
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-[#475569]">
                      <Phone className="h-3.5 w-3.5" />
                      <span>
                        {detail.office.contact_name} ·{" "}
                        {detail.office.contact_phone} ·{" "}
                        {detail.office.contact_email}
                      </span>
                    </p>
                  </div>
                </>
              )}
            </div>

            {detail && (
              <div className="border-t border-[#E2E8F0] p-4">
                <Button
                  className="w-full"
                  onClick={() =>
                    navigate(
                      `/navigation?destination=${encodeURIComponent(
                        detail.navigate_to || detail.office_id
                      )}`
                    )
                  }
                >
                  <Compass className="h-4 w-4" />
                  <span>{t("services.navigateToOffice")}</span>
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
