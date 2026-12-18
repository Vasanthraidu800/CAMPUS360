import { useTranslation } from "react-i18next";

import { AppShell } from "../components/layout/AppShell";
import { Card } from "../components/ui";

export type RouteSectionKey =
  | "student"
  | "assistant"
  | "services"
  | "navigation"
  | "attendance"
  | "timetable"
  | "notices"
  | "faculty"
  | "management"
  | "managementNotices"
  | "audit";

const CARD_KEYS: Record<RouteSectionKey, string[]> = {
  student: ["card1", "card2", "card3"],
  assistant: ["card1", "card2"],
  services: ["card1", "card2"],
  navigation: ["card1", "card2"],
  attendance: ["card1", "card2"],
  timetable: ["card1", "card2"],
  notices: ["card1"],
  faculty: ["card1", "card2"],
  management: ["card1", "card2"],
  managementNotices: ["card1", "card2"],
  audit: ["card1"],
};

export function WorkspacePlaceholderPage({
  sectionKey,
}: {
  sectionKey: RouteSectionKey;
}) {
  const { t } = useTranslation();
  const title = t(`routes.${sectionKey}.title`);
  const subtitle = t(`routes.${sectionKey}.subtitle`);
  const cards = CARD_KEYS[sectionKey];

  return (
    <AppShell title={title}>
      <div className="space-y-5">
        <div>
          <p className="text-sm text-[#334155]">{subtitle}</p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((c) => (
            <Card key={c} className="flex flex-col justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-[#0B1F3A]">
                  {t(`routes.${sectionKey}.${c}Title`)}
                </h2>
                <p className="mt-1 text-sm text-[#334155]">
                  {t(`routes.${sectionKey}.${c}Desc`)}
                </p>
              </div>
              <div className="space-y-2 pt-2">
                <div className="h-3 w-3/4 rounded-full bg-[#0B1F3A]/10 animate-pulse" />
                <div className="h-3 w-1/2 rounded-full bg-[#0B1F3A]/10 animate-pulse" />
              </div>
            </Card>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
