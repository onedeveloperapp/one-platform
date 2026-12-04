"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button, Divider, ListItemText, ListSubheader, Menu, MenuItem, Typography } from "@mui/material";

import NiCheck from "@/icons/nexture/ni-check";
import NiChevronLeftSmall from "@/icons/nexture/ni-chevron-left-small";
import NiChevronRightSmall from "@/icons/nexture/ni-chevron-right-small";
import NiFilter from "@/icons/nexture/ni-filter";
import type { TeamPerson } from "@/lib/whatsapp/conversations";
import {
  INBOX_FILTER_GROUPS,
  INBOX_TABS,
  type InboxCounts,
  type InboxPlace,
  type InboxView,
} from "@/lib/whatsapp/inbox-list";

/** The views a link of the home opens that the menu does not list: named in it only while they are on. */
const HOME_VIEWS: readonly InboxView[] = ["esperando", "chamou", "com-pessoa"];

/**
 * "Filtros" of the attendance list (the canvas the owner approved on 2026-12-03): the views beyond the tabs, by
 * group (what waits for somebody, who attends, the rest), each with how many it holds, and the list narrowed to who
 * holds a conversation or to an area, a step inside the same menu. The button says how many filters are on.
 */
export default function FiltersMenu({
  place,
  counts,
  team,
  areas,
  me,
  longWaitHours,
  on,
  onPlace,
}: {
  place: InboxPlace;
  counts: InboxCounts;
  team: TeamPerson[];
  areas: { id: string; name: string }[];
  me: string;
  longWaitHours: number;
  /** How many filters are on: a view of the menu, a person, an area. */
  on: number;
  onPlace: (next: Partial<InboxPlace>) => void;
}) {
  const t = useTranslations("product");
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [step, setStep] = useState<"views" | "who">("views");
  const close = () => {
    setAnchor(null);
    setStep("views");
  };
  const pick = (next: Partial<InboxPlace>) => {
    close();
    onPlace(next);
  };
  const viewLabel = (view: InboxView) =>
    view === "longa-espera" ? t("inbox-view-longa-espera", { hours: longWaitHours }) : t(`inbox-view-${view}`);

  const viewItem = (view: InboxView) => {
    const chosen = place.view === view;
    return (
      <MenuItem
        key={view}
        selected={chosen}
        aria-checked={chosen}
        role="menuitemcheckbox"
        onClick={() => pick({ view: chosen ? "todas" : view })}
        className="gap-3"
      >
        <ListItemText>{viewLabel(view)}</ListItemText>
        <Typography variant="body2" component="span" className="text-text-secondary">
          {counts[view]}
        </Typography>
      </MenuItem>
    );
  };

  const homeView = HOME_VIEWS.find((view) => view === place.view) ?? null;
  const whoLabel = place.person
    ? (team.find((person) => person.id === place.person)?.name ?? null)
    : place.area
      ? (areas.find((area) => area.id === place.area)?.name ?? null)
      : null;

  return (
    <>
      <Button
        variant="outlined"
        color="grey"
        startIcon={<NiFilter size="small" />}
        aria-haspopup="menu"
        aria-expanded={anchor ? "true" : undefined}
        onClick={(event) => setAnchor(event.currentTarget)}
        className="flex-none"
      >
        {on > 0 ? t("inbox-filters-on", { count: on }) : t("inbox-filters")}
      </Button>
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ paper: { className: "min-w-72 max-h-[70vh]" } }}
      >
        {step === "views"
          ? [
              <ListSubheader key="waits">{t("inbox-filters-waits")}</ListSubheader>,
              ...INBOX_FILTER_GROUPS[0].views.map(viewItem),
              <ListSubheader key="who">{t("inbox-filters-who")}</ListSubheader>,
              ...INBOX_FILTER_GROUPS[1].views.map(viewItem),
              <MenuItem key="by" onClick={() => setStep("who")} className="gap-3">
                <ListItemText secondary={whoLabel ?? undefined}>{t("inbox-filters-person-area")}</ListItemText>
                <NiChevronRightSmall size="small" className="text-text-secondary" />
              </MenuItem>,
              <ListSubheader key="other">{t("inbox-filters-other")}</ListSubheader>,
              ...INBOX_FILTER_GROUPS[2].views.map(viewItem),
              ...(homeView ? [<Divider key="home-divider" />, viewItem(homeView)] : []),
              ...(on > 0
                ? [
                    <Divider key="clear-divider" />,
                    <MenuItem
                      key="clear"
                      onClick={() =>
                        pick({
                          view: INBOX_TABS.includes(place.view as (typeof INBOX_TABS)[number]) ? place.view : "todas",
                          person: null,
                          area: null,
                        })
                      }
                    >
                      {t("inbox-filters-clear")}
                    </MenuItem>,
                  ]
                : []),
            ]
          : [
              <MenuItem key="back" onClick={() => setStep("views")} className="gap-2">
                <NiChevronLeftSmall size="small" className="text-text-secondary" />
                {t("inbox-filters-back")}
              </MenuItem>,
              <ListSubheader key="people">{t("inbox-filters-people")}</ListSubheader>,
              ...team.map((person) => {
                const chosen = place.person === person.id;
                return (
                  <MenuItem
                    key={person.id}
                    selected={chosen}
                    aria-checked={chosen}
                    role="menuitemcheckbox"
                    onClick={() => pick({ person: chosen ? null : person.id })}
                    className="gap-3"
                  >
                    <ListItemText>
                      {person.id === me ? t("inbox-filters-person-you", { name: person.name }) : person.name}
                    </ListItemText>
                    {chosen ? <NiCheck size="small" /> : null}
                    <Typography variant="body2" component="span" className="text-text-secondary">
                      {person.holding}
                    </Typography>
                  </MenuItem>
                );
              }),
              ...(areas.length > 0
                ? [
                    <ListSubheader key="areas">{t("inbox-filters-areas")}</ListSubheader>,
                    ...areas.map((area) => {
                      const chosen = place.area === area.id;
                      return (
                        <MenuItem
                          key={area.id}
                          selected={chosen}
                          aria-checked={chosen}
                          role="menuitemcheckbox"
                          onClick={() => pick({ area: chosen ? null : area.id })}
                          className="gap-3"
                        >
                          <ListItemText>{area.name}</ListItemText>
                          {chosen ? <NiCheck size="small" /> : null}
                        </MenuItem>
                      );
                    }),
                  ]
                : []),
            ]}
      </Menu>
    </>
  );
}
