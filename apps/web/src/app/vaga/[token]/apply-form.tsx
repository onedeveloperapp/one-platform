"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { Alert, Box, Button, Checkbox, FormControlLabel, TextField, Typography } from "@mui/material";

import { PhoneField } from "@/components/product/fields";
import OutcomeDialog from "@/components/product/outcome-dialog";
import StateLine from "@/components/product/state-line";
import NiCheck from "@/icons/nexture/ni-check";
import NiClock from "@/icons/nexture/ni-clock";
import { mimeOf, uploadToSignedUrl } from "@/lib/files/browser-upload";
import { sendApplication, startApplicationUpload } from "@/lib/team/vacancy-apply-actions";
import { onlyDigits } from "@flyee/fields";

const ACCEPT = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const ERROR_KEY: Record<string, string> = {
  not_found: "vaga-error-closed",
  already_applied: "vaga-error-already",
  type_not_allowed: "vaga-error-type",
  too_large: "vaga-error-large",
  rate_limited: "vaga-error-busy",
  not_uploaded: "vaga-error-upload",
  unavailable: "vaga-error-unavailable",
};
const FIELD_KEY: Record<string, string> = {
  name: "vaga-field-error-name",
  email: "vaga-field-error-email",
  phone: "vaga-field-error-phone",
  file: "vaga-field-error-file",
};

/**
 * The application of a vacancy's public link: the name, the e-mail, the WhatsApp and the résumé (a PDF or a Word
 * document), and the agreement to the talent bank, unticked until the person ticks it, kept with the very words they
 * read. What a selection may not ask (a photo, an age, the marital status, health) is said as not asked nor used.
 */
export default function ApplyForm({ token }: { token: string }) {
  const t = useTranslations("product");
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [bank, setBank] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ code: string; field?: string } | null>(null);
  const [sent, setSent] = useState(false);
  // Once the dialog is closed the page keeps saying the application went: it had come back as an empty form, as if
  // nothing had been sent (2026-12-04).
  const [finished, setFinished] = useState<{ email: string; bank: boolean } | null>(null);

  const send = async () => {
    if (!file) {
      setProblem({ code: "invalid_data", field: "file" });
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const mime = mimeOf(file);
      const started = await startApplicationUpload(token, { name: file.name, mime, bytes: file.size });
      if (!started.ok) {
        setProblem({ code: started.code });
        return;
      }
      const uploaded = await uploadToSignedUrl({
        storagePath: started.storagePath,
        uploadToken: started.uploadToken,
        file,
        contentType: mime,
      });
      if (!uploaded) {
        setProblem({ code: "not_uploaded" });
        return;
      }
      const result = await sendApplication(token, {
        fileId: started.fileId,
        name: name.trim(),
        email: email.trim(),
        phone: onlyDigits(phone),
        bank,
        bankText: t("vaga-bank"),
      });
      if (!result.ok) {
        setProblem({ code: result.code, field: result.field });
        return;
      }
      setSent(true);
    } catch {
      setProblem({ code: "failed" });
    } finally {
      setBusy(false);
    }
  };

  const fieldError = (field: string) =>
    problem?.field === field ? t(FIELD_KEY[field] ?? "vaga-field-error-generic") : undefined;
  const generic = problem && !problem.field ? t(ERROR_KEY[problem.code] ?? "vaga-error-failed") : null;

  if (finished) {
    return (
      <Box className="flex flex-col gap-3" role="status">
        <StateLine tone="done">{t("vaga-sent-line", { email: finished.email })}</StateLine>
        <StateLine tone="info">{t("vaga-sent-next")}</StateLine>
        <StateLine tone="info">{finished.bank ? t("vaga-sent-bank") : t("vaga-sent-no-bank")}</StateLine>
      </Box>
    );
  }

  return (
    <Box
      component="form"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy) void send();
      }}
    >
      {generic ? (
        <Alert severity="error" className="neutral">
          {generic}
        </Alert>
      ) : null}
      <TextField
        label={t("vaga-field-name")}
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={Boolean(fieldError("name"))}
        helperText={fieldError("name")}
        slotProps={{ htmlInput: { maxLength: 120, autoComplete: "name" } }}
        required
      />
      <TextField
        type="email"
        label={t("vaga-field-email")}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        error={Boolean(fieldError("email"))}
        helperText={fieldError("email")}
        slotProps={{ htmlInput: { maxLength: 254, autoComplete: "email" } }}
        required
      />
      <PhoneField
        label={t("vaga-field-phone")}
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
        error={Boolean(fieldError("phone"))}
        helperText={fieldError("phone")}
      />
      <Box className="flex flex-col gap-1">
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          hidden
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
        <Box className="flex flex-wrap items-center gap-3">
          <Button variant="outlined" color="grey" onClick={() => input.current?.click()} disabled={busy}>
            {file ? t("vaga-file-again") : t("vaga-file")}
          </Button>
          <Typography variant="body2" className="text-text-secondary break-all">
            {file ? file.name : t("vaga-file-none")}
          </Typography>
        </Box>
        {fieldError("file") ? (
          <Typography variant="caption" className="text-error">
            {fieldError("file")}
          </Typography>
        ) : null}
      </Box>
      <FormControlLabel
        control={<Checkbox checked={bank} onChange={(event) => setBank(event.target.checked)} />}
        label={t("vaga-bank")}
        className="items-start"
      />
      <Typography variant="body2" className="text-text-secondary">
        {t("vaga-privacy")}
      </Typography>
      <Box>
        <Button type="submit" variant="contained" disabled={busy || !name.trim() || !email.trim() || !file}>
          {busy ? t("vaga-sending") : t("vaga-send")}
        </Button>
      </Box>
      <OutcomeDialog
        open={sent}
        tone="done"
        title={t("vaga-sent-title")}
        lines={[
          { key: "next", icon: <NiClock size="medium" />, text: t("vaga-sent-next") },
          { key: "bank", icon: <NiCheck size="medium" />, text: bank ? t("vaga-sent-bank") : t("vaga-sent-no-bank") },
        ]}
        closeLabel={t("vaga-sent-close")}
        onClose={() => {
          setSent(false);
          setFinished({ email: email.trim(), bank });
        }}
      />
    </Box>
  );
}
