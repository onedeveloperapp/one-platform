"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  TextField,
} from "@mui/material";

import CardTitle from "@/components/product/card-title";
import EmptyState from "@/components/product/empty-state";
import FactGrid from "@/components/product/fact-grid";
import { CnpjField, CpfField } from "@/components/product/fields/document-field";
import PhoneField from "@/components/product/fields/phone-field";
import SecondFactorPrompt from "@/components/product/second-factor-prompt";
import SidePanel from "@/components/product/side-panel";
import IllustrationAccounts from "@/icons/illustrations/illustration-accounts";
import NiMoney from "@/icons/nexture/ni-money";
import { type FirmPaymentInfo, isPixKind, PIX_KINDS, pixKeyWords, type PixKind } from "@/lib/finance/payment-info";
import { saveFirmPaymentInfo } from "@/lib/finance/reminder-actions";
import { onlyDigits } from "@flyee/fields";

const ERROR_KEY: Record<string, string> = {
  not_allowed: "payment-info-error-not-allowed",
  second_factor: "payment-info-error-second-factor",
  support_visit: "payment-info-error-support",
};
const FIELD_KEY: Record<string, string> = {
  pix_kind: "payment-info-error-kind",
  pix_key: "payment-info-error-key",
  beneficiary: "payment-info-error-beneficiary",
  link: "payment-info-error-link",
};
const errorKey = (code: string, field?: string) =>
  (code === "invalid_data" && field ? FIELD_KEY[field] : ERROR_KEY[code]) ?? "payment-info-error-failed";

/**
 * How the firm's client pays it (migration 0321): the Pix key the firm already uses and the name the bank shows, or a
 * link of payment, which the reminder of payment writes in the firm's name. Who configures the books says it, with the
 * second factor. Nothing of it moves money: the client pays the firm's own account, and the payment is read in the
 * statement.
 */
export default function PaymentInfoCard({
  info,
  configures,
  factor,
}: {
  info: FirmPaymentInfo | null;
  configures: boolean;
  factor: "ok" | "challenge" | "missing";
}) {
  const t = useTranslations("product");
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  return (
    <Card component="section" id="pagamento" aria-labelledby="finance-settings-payment">
      <CardContent className="flex flex-col gap-4">
        <CardTitle
          id="finance-settings-payment"
          icon={<NiMoney size="medium" />}
          tone="accent-1"
          title={t("payment-info-title")}
          description={t("payment-info-description")}
          actions={
            configures ? (
              <Button size="small" variant="outlined" color="grey" onClick={() => setEditing(true)}>
                {info ? t("payment-info-change") : t("payment-info-add")}
              </Button>
            ) : undefined
          }
        />
        {info ? (
          <FactGrid
            facts={[
              {
                key: "pix",
                label: t("payment-info-pix"),
                value: info.pixKey
                  ? `${pixKeyWords(info.pixKind, info.pixKey)}${info.pixKind ? ` (${t(`payment-info-kind-${info.pixKind}`)})` : ""}`
                  : undefined,
              },
              { key: "beneficiary", label: t("payment-info-beneficiary"), value: info.beneficiary ?? undefined },
              { key: "link", label: t("payment-info-link"), value: info.link ?? undefined, wide: true },
            ]}
          />
        ) : (
          <EmptyState
            illustration={<IllustrationAccounts />}
            layout="row"
            framed={false}
            titleAs="h3"
            title={t("payment-info-none")}
            description={t("payment-info-none-body")}
          />
        )}
      </CardContent>
      {editing ? (
        <PaymentInfoPanel
          info={info}
          factor={factor}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            router.refresh();
          }}
        />
      ) : null}
    </Card>
  );
}

function PaymentInfoPanel({
  info,
  factor,
  onClose,
  onSaved,
}: {
  info: FirmPaymentInfo | null;
  factor: "ok" | "challenge" | "missing";
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("product");
  const [kind, setKind] = useState<PixKind>(info?.pixKind ?? "cnpj");
  const [key, setKey] = useState(pixKeyWords(info?.pixKind ?? null, info?.pixKey ?? null) ?? "");
  const [beneficiary, setBeneficiary] = useState(info?.beneficiary ?? "");
  const [link, setLink] = useState(info?.link ?? "");
  const [confirmed, setConfirmed] = useState(factor === "ok");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const typed = key.trim();
      const result = await saveFirmPaymentInfo({
        pixKind: typed ? kind : null,
        pixKey: typed ? (kind === "cnpj" || kind === "cpf" || kind === "phone" ? onlyDigits(typed) : typed) : null,
        beneficiary: beneficiary.trim() || null,
        link: link.trim() || null,
      });
      if (result.ok) return onSaved();
      if (result.code === "second_factor") setConfirmed(false);
      setProblem(t(errorKey(result.code, result.field)));
    } catch {
      setProblem(t("payment-info-error-failed"));
    } finally {
      setBusy(false);
    }
  };

  const keyField =
    kind === "cnpj" ? (
      <CnpjField
        label={t("payment-info-pix")}
        value={key}
        onChange={(event) => setKey(event.target.value)}
        invalidMessage={t("payment-info-error-key")}
        fullWidth
      />
    ) : kind === "cpf" ? (
      <CpfField
        label={t("payment-info-pix")}
        value={key}
        onChange={(event) => setKey(event.target.value)}
        invalidMessage={t("payment-info-error-key")}
        fullWidth
      />
    ) : kind === "phone" ? (
      <PhoneField
        label={t("payment-info-pix")}
        value={key}
        onChange={(event) => setKey(event.target.value)}
        invalidMessage={t("payment-info-error-key")}
        fullWidth
      />
    ) : (
      <TextField
        label={t("payment-info-pix")}
        value={key}
        onChange={(event) => setKey(event.target.value)}
        type={kind === "email" ? "email" : "text"}
        slotProps={{ htmlInput: { maxLength: 120 } }}
        fullWidth
      />
    );

  return (
    <SidePanel
      onClose={onClose}
      closeLabel={t("payment-info-cancel")}
      icon={<NiMoney size="medium" />}
      tone="accent-1"
      busy={busy}
      title={t("payment-info-title")}
      description={t("payment-info-panel-body")}
      actions={
        <>
          <Button variant="contained" disabled={busy || !confirmed} onClick={() => void save()}>
            {t("payment-info-save")}
          </Button>
          <Button variant="text" color="grey" disabled={busy} onClick={onClose}>
            {t("payment-info-cancel")}
          </Button>
        </>
      }
    >
      {!confirmed ? (
        <SecondFactorPrompt
          state={factor === "missing" ? "missing" : "challenge"}
          onConfirmed={() => setConfirmed(true)}
        />
      ) : null}
      {problem ? (
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {problem}
        </Alert>
      ) : null}
      <Box className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <FormControl fullWidth>
          <InputLabel id="payment-info-kind">{t("payment-info-kind")}</InputLabel>
          <Select
            labelId="payment-info-kind"
            label={t("payment-info-kind")}
            value={kind}
            onChange={(event) => {
              if (isPixKind(event.target.value)) {
                setKind(event.target.value);
                setKey("");
              }
            }}
          >
            {PIX_KINDS.map((item) => (
              <MenuItem key={item} value={item}>
                {t(`payment-info-kind-${item}`)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        {keyField}
      </Box>
      <TextField
        label={t("payment-info-beneficiary")}
        helperText={t("payment-info-beneficiary-help")}
        value={beneficiary}
        onChange={(event) => setBeneficiary(event.target.value)}
        slotProps={{ htmlInput: { maxLength: 120 } }}
        fullWidth
      />
      <TextField
        label={t("payment-info-link")}
        helperText={t("payment-info-link-help")}
        value={link}
        onChange={(event) => setLink(event.target.value)}
        placeholder="https://"
        slotProps={{ htmlInput: { maxLength: 300 } }}
        fullWidth
      />
    </SidePanel>
  );
}
