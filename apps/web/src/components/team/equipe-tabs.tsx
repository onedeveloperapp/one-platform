"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { Card, Tab, Tabs } from "@mui/material";

/** The pages of Equipe (M7 item L, the owner's canvas of 2026-12-03): the Time, the vacancies and the payroll. */
export const EQUIPE_TABS = ["time", "vagas", "folha"] as const;
export type EquipeTab = (typeof EQUIPE_TABS)[number];

const HREF: Record<EquipeTab, string> = { time: "/equipe", vagas: "/equipe/vagas", folha: "/equipe/folha" };
const LABEL: Record<EquipeTab, string> = {
  time: "equipe-tab-time",
  vagas: "equipe-tab-vagas",
  folha: "equipe-tab-folha",
};

/**
 * The strip of Equipe's pages, each a page of its own (a link, so the address says where the person is): only the
 * pages this person reads are drawn, and with one there is no strip.
 *
 * Closest catalog entries: none of the product layer; it is MUI's Tabs in the template's underlined look, as the
 * case's tabs (`casos/[id]/components/case-tabs-bar.tsx`).
 */
export default function EquipeTabs({ tab, available }: { tab: EquipeTab; available: readonly EquipeTab[] }) {
  const t = useTranslations("product");
  const shown = EQUIPE_TABS.filter((key) => key === tab || available.includes(key));
  if (shown.length < 2) return null;
  return (
    <Card className="px-2">
      <Tabs
        value={tab}
        variant="scrollable"
        scrollButtons={false}
        aria-label={t("equipe-tabs-label")}
        className="underlined border-b-0"
      >
        {shown.map((key) => (
          <Tab key={key} value={key} label={t(LABEL[key])} component={Link} href={HREF[key]} />
        ))}
      </Tabs>
    </Card>
  );
}
