"use client";

import type { AttendantColleague, AttendantReferral } from "./attendant-state";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControlLabel,
  TextField,
  Typography,
} from "@mui/material";

import ChoiceChips from "@/components/product/choice-chips";
import ConfirmActionDialog from "@/components/product/confirm-action-dialog";
import EmptyState from "@/components/product/empty-state";
import { PhoneField } from "@/components/product/fields";
import QuickActions from "@/components/product/quick-actions";
import SectionTitle from "@/components/product/section-title";
import SidePanel from "@/components/product/side-panel";
import StateLine from "@/components/product/state-line";
import { useUnsavedGuard } from "@/components/product/unsaved-guard";
import IllustrationSupport from "@/icons/illustrations/illustration-support";
import NiArrowDown from "@/icons/nexture/ni-arrow-down";
import NiArrowUp from "@/icons/nexture/ni-arrow-up";
import NiChevronRightSmall from "@/icons/nexture/ni-chevron-right-small";
import NiCross from "@/icons/nexture/ni-cross";
import NiPen from "@/icons/nexture/ni-pen";
import NiPlus from "@/icons/nexture/ni-plus";
import NiUserPlus from "@/icons/nexture/ni-user-plus";
import { firstNameOf } from "@/lib/cases/cases";
import {
  type ColleagueInput,
  moveColleague,
  removeColleague,
  saveColleague,
} from "@/lib/conversations/attendant-actions";
import { onlyDigits } from "@flyee/fields";

/** What a refused registration says, by the database's code. */
const SAVE_ERROR_KEY: Record<string, string> = {
  invalid_name: "attendant-colleague-error-name",
  invalid_oab: "attendant-colleague-error-oab",
  invalid_city: "attendant-colleague-error-city",
  invalid_phone: "attendant-colleague-error-phone",
  invalid_email: "attendant-colleague-error-email",
  no_contact: "attendant-colleague-error-contact",
  no_areas: "attendant-colleague-error-areas",
  invalid_area: "attendant-colleague-error-areas",
  area_attended: "attendant-colleague-error-attended",
  not_aware: "attendant-colleague-error-aware",
  already_registered: "attendant-colleague-error-already",
  second_factor_required: "attendant-error-second-factor",
  not_allowed_in_support_session: "attendant-error-support",
  not_authorized: "attendant-error-not-authorized",
};

/**
 * The colleagues the firm refers for the areas it does not attend (migration 0340, M7's item D), grouped by area, each
 * with how many times ONE referred them; the areas with nobody said in one line; the rule of the choice; and the
 * last referrals. Who manages the attendant registers, changes, orders and stops referring a colleague. A colleague of
 * an area the firm now attends stays listed under it, said as no longer referred there (0343): they were not lost.
 */
export default function ColleaguesSection({
  colleagues,
  referable,
  areaNames,
  referrals,
  editable,
}: {
  colleagues: AttendantColleague[] | null;
  referable: { key: string; name: string }[] | null;
  areaNames: Record<string, string>;
  referrals: AttendantReferral[] | null;
  editable: boolean;
}) {
  const t = useTranslations("product");
  const router = useRouter();
  const [editing, setEditing] = useState<AttendantColleague | "new" | null>(null);
  const [removing, setRemoving] = useState<AttendantColleague | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const move = async (colleague: AttendantColleague, direction: "up" | "down", area: string) => {
    setBusy(true);
    setProblem(null);
    const done = await moveColleague(colleague.id, direction, area).catch(() => null);
    setBusy(false);
    if (!done?.ok) setProblem(SAVE_ERROR_KEY[done?.code ?? ""] ?? "attendant-colleague-error");
    else router.refresh();
  };

  const add = editable ? (
    <Button
      variant="outlined"
      size="small"
      color="grey"
      startIcon={<NiPlus size="small" />}
      onClick={() => setEditing("new")}
      disabled={!referable || referable.length === 0}
    >
      {t("attendant-colleague-add")}
    </Button>
  ) : undefined;

  // The areas the firm does not attend, each with its colleagues in the firm's order; then any area a colleague has
  // that the firm attends now (or, when those areas could not be read, every area of a colleague), so nobody is lost.
  const nameOf = (key: string) => areaNames[key] ?? key;
  const referableKeys = new Set((referable ?? []).map((area) => area.key));
  const otherKeys = [...new Set((colleagues ?? []).flatMap((colleague) => colleague.areas))].filter(
    (key) => !referableKeys.has(key),
  );
  const groups = [
    ...(referable ?? []).map((area) => ({ area, referred: true })),
    ...otherKeys.map((key) => ({ area: { key, name: nameOf(key) }, referred: referable === null })),
  ]
    .map((group) => ({
      ...group,
      list: (colleagues ?? []).filter((colleague) => colleague.areas.includes(group.area.key)),
    }))
    .filter((group) => group.list.length > 0);
  const nobody = (referable ?? []).filter((area) => !groups.some((group) => group.area.key === area.key));

  return (
    <Box className="flex flex-col gap-3">
      <SectionTitle
        id="attendant-colleagues"
        title={t("attendant-colleagues-title")}
        variant="subtitle1"
        description={t("attendant-colleagues-hint")}
        action={colleagues && colleagues.length > 0 ? add : undefined}
      />
      {problem ? (
        <Alert severity="error" className="neutral bg-background-paper/60!" onClose={() => setProblem(null)}>
          {t(problem)}
        </Alert>
      ) : null}
      {referable === null && colleagues !== null ? (
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {t("attendant-referable-error")}
        </Alert>
      ) : null}
      {colleagues === null ? (
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {t("attendant-colleagues-error")}
        </Alert>
      ) : colleagues.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState
              illustration={<IllustrationSupport />}
              layout="row"
              framed={false}
              titleAs="h3"
              title={t("attendant-colleagues-empty-title")}
              description={t("attendant-colleagues-empty-body")}
              action={
                editable && referable && referable.length > 0
                  ? { label: t("attendant-colleague-add"), onClick: () => setEditing("new") }
                  : undefined
              }
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-4">
            {groups.map(({ area, list, referred }) => (
              <Box
                key={area.key}
                component="section"
                aria-labelledby={`colleagues-${area.key}`}
                className="flex flex-col gap-1"
              >
                <Typography id={`colleagues-${area.key}`} variant="subtitle2" component="h3" className="mb-0">
                  {area.name}
                </Typography>
                {referred ? null : (
                  <StateLine tone="info">{t("attendant-colleagues-attended", { area: area.name })}</StateLine>
                )}
                {list.map((colleague, index) => (
                  <StateLine
                    key={colleague.id}
                    tone="info"
                    icon={<NiUserPlus size="small" />}
                    status={t("attendant-colleague-referrals", { count: colleague.referrals })}
                    action={
                      editable ? (
                        <QuickActions
                          label={t("attendant-colleague-actions", { name: colleague.name })}
                          actions={[
                            {
                              key: "edit",
                              label: t("attendant-colleague-edit"),
                              icon: <NiPen size="small" />,
                              onClick: () => setEditing(colleague),
                            },
                            ...(referred && index > 0
                              ? [
                                  {
                                    key: "up",
                                    label: t("attendant-colleague-up"),
                                    icon: <NiArrowUp size="small" />,
                                    disabled: busy,
                                    onClick: () => void move(colleague, "up", area.key),
                                  },
                                ]
                              : []),
                            ...(referred && index < list.length - 1
                              ? [
                                  {
                                    key: "down",
                                    label: t("attendant-colleague-down"),
                                    icon: <NiArrowDown size="small" />,
                                    disabled: busy,
                                    onClick: () => void move(colleague, "down", area.key),
                                  },
                                ]
                              : []),
                            {
                              key: "remove",
                              label: t("attendant-colleague-remove"),
                              icon: <NiCross size="small" />,
                              onClick: () => setRemoving(colleague),
                            },
                          ]}
                        />
                      ) : undefined
                    }
                  >
                    <Box component="span" className="flex flex-col">
                      <Box component="span" className="text-text-primary font-semibold">
                        {colleague.name}
                      </Box>
                      <Box component="span" className="text-text-secondary">
                        {[colleague.oab, colleague.city, colleague.phone ?? colleague.email]
                          .filter(Boolean)
                          .join(" · ")}
                      </Box>
                    </Box>
                  </StateLine>
                ))}
              </Box>
            ))}
            {nobody.length > 0 ? (
              <StateLine tone="info">
                {t("attendant-colleagues-nobody", { areas: nobody.map((area) => area.name).join(", ") })}
              </StateLine>
            ) : null}
            <Typography variant="caption" className="text-text-secondary">
              {t("attendant-colleagues-rule")}
            </Typography>
          </CardContent>
        </Card>
      )}

      {referrals === null ? (
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {t("attendant-referrals-error")}
        </Alert>
      ) : referrals.length > 0 ? (
        <Box component="section" aria-labelledby="attendant-referrals" className="flex flex-col gap-2 pt-2">
          <SectionTitle
            id="attendant-referrals"
            title={t("attendant-referrals-title")}
            variant="subtitle1"
            as="h3"
            action={
              <Button
                variant="text"
                size="small"
                color="grey"
                href="/marketing/funil"
                LinkComponent={Link}
                endIcon={<NiChevronRightSmall size="small" />}
              >
                {t("attendant-referrals-funnel")}
              </Button>
            }
          />
          <Card>
            <CardContent className="flex flex-col gap-1">
              {referrals.map((referral) => (
                <StateLine key={referral.id} tone="done" status={referral.at}>
                  <Box component="span" className="flex flex-col">
                    <Box component="span" className="text-text-primary font-semibold">
                      {referral.contact || t("attendant-referral-someone")}
                    </Box>
                    <Box component="span" className="text-text-secondary">
                      {t(referral.byState ? "attendant-referral-line-state" : "attendant-referral-line", {
                        area: referral.area,
                        colleague: referral.colleague,
                      })}
                    </Box>
                  </Box>
                </StateLine>
              ))}
            </CardContent>
          </Card>
        </Box>
      ) : null}

      {editing ? (
        <ColleaguePanel
          colleague={editing === "new" ? null : editing}
          referable={referable ?? []}
          nameOf={nameOf}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      ) : null}
      {removing ? (
        <ConfirmActionDialog
          title={t("attendant-colleague-remove-title", { name: removing.name })}
          consequences={[t("attendant-colleague-remove-consequence")]}
          stays={[t("attendant-colleague-remove-stays")]}
          requireReason={false}
          confirmLabel={t("attendant-colleague-remove-confirm")}
          cancelLabel={t("cancel")}
          busyLabel={t("attendant-saving")}
          tone="danger"
          onConfirm={async () => {
            const done = await removeColleague(removing.id).catch(() => null);
            if (!done?.ok) return t(SAVE_ERROR_KEY[done?.code ?? ""] ?? "attendant-colleague-error");
            setRemoving(null);
            router.refresh();
            return null;
          }}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </Box>
  );
}

/** A colleague registered or changed, in the panel at the side: their contact, their areas, and that they know. */
function ColleaguePanel({
  colleague,
  referable,
  nameOf,
  onClose,
  onSaved,
}: {
  colleague: AttendantColleague | null;
  referable: { key: string; name: string }[];
  nameOf: (key: string) => string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("product");
  const [form, setForm] = useState<ColleagueInput>(() => ({
    name: colleague?.name ?? "",
    oab: colleague ? `${colleague.oabUf} ${colleague.oabNumber}` : "",
    city: colleague?.city ?? "",
    phone: colleague?.phone ?? "",
    email: colleague?.email ?? "",
    areas: colleague?.areas ?? [],
    aware: colleague !== null,
  }));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const guard = useUnsavedGuard(form, onClose, { busy });
  const set = <K extends keyof ColleagueInput>(key: K, value: ColleagueInput[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  // The areas offered: those the firm does not attend, and any the colleague already had.
  const options = [
    ...referable.map((area) => ({ value: area.key, label: area.name })),
    ...form.areas
      .filter((key) => !referable.some((area) => area.key === key))
      .map((key) => ({ value: key, label: nameOf(key) })),
  ];
  const first = firstNameOf(form.name);

  const submit = async () => {
    setBusy(true);
    setProblem(null);
    const done = await saveColleague(colleague?.id ?? null, { ...form, phone: onlyDigits(form.phone) }).catch(
      () => null,
    );
    setBusy(false);
    if (!done?.ok) {
      setProblem(SAVE_ERROR_KEY[done?.code ?? ""] ?? "attendant-colleague-error");
      return;
    }
    onSaved();
  };

  return (
    <>
      <SidePanel
        onClose={guard.close}
        closeLabel={t("close")}
        title={t(colleague ? "attendant-colleague-edit-title" : "attendant-colleague-new-title")}
        description={t("attendant-colleague-panel-hint")}
        icon={<NiUserPlus size="medium" />}
        busy={busy}
        onSubmit={() => void submit()}
        actions={
          <>
            <Button type="submit" variant="contained" disabled={busy}>
              {t(busy ? "attendant-saving" : "attendant-colleague-save")}
            </Button>
            <Button variant="text" color="grey" onClick={guard.close} disabled={busy}>
              {t("cancel")}
            </Button>
          </>
        }
      >
        <Box className="flex flex-col gap-4">
          <TextField
            label={t("attendant-colleague-name")}
            value={form.name}
            onChange={(event) => set("name", event.target.value.slice(0, 200))}
            required
          />
          <TextField
            label={t("attendant-colleague-oab")}
            placeholder={t("attendant-colleague-oab-example")}
            value={form.oab}
            onChange={(event) => set("oab", event.target.value.slice(0, 40))}
            required
          />
          <TextField
            label={t("attendant-colleague-city")}
            value={form.city}
            onChange={(event) => set("city", event.target.value.slice(0, 120))}
            required
          />
          <PhoneField
            label={t("attendant-colleague-phone")}
            value={form.phone}
            onChange={(event) => set("phone", event.target.value)}
            helperText={t("attendant-colleague-phone-help")}
            invalidMessage={t("attendant-colleague-error-phone")}
          />
          <TextField
            type="email"
            label={t("attendant-colleague-email")}
            value={form.email}
            onChange={(event) => set("email", event.target.value.slice(0, 200))}
          />
          <Box className="flex flex-col gap-2">
            <Typography id="colleague-areas" variant="subtitle2" component="p" className="mb-0">
              {t("attendant-colleague-areas")}
            </Typography>
            <ChoiceChips
              labelledBy="colleague-areas"
              options={options}
              selected={form.areas}
              onToggle={(value) =>
                set(
                  "areas",
                  form.areas.includes(value) ? form.areas.filter((key) => key !== value) : [...form.areas, value],
                )
              }
            />
            <Typography variant="caption" className="text-text-secondary">
              {t("attendant-colleague-areas-help")}
            </Typography>
          </Box>
          <FormControlLabel
            control={<Checkbox checked={form.aware} onChange={(event) => set("aware", event.target.checked)} />}
            label={first ? t("attendant-colleague-aware", { name: first }) : t("attendant-colleague-aware-nameless")}
          />
          {problem ? (
            <Box role="alert">
              <StateLine tone="failed">{t(problem)}</StateLine>
            </Box>
          ) : null}
        </Box>
      </SidePanel>
      {guard.dialog}
    </>
  );
}
