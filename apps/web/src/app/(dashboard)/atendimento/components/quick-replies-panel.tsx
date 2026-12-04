"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Alert,
  Box,
  Button,
  FormControl,
  FormHelperText,
  FormLabel,
  Input,
  InputAdornment,
  List,
  ListItem,
  Typography,
} from "@mui/material";

import EmptyState from "@/components/product/empty-state";
import QuickActions from "@/components/product/quick-actions";
import SidePanel from "@/components/product/side-panel";
import IllustrationSupport from "@/icons/illustrations/illustration-support";
import NiArchive from "@/icons/nexture/ni-archive";
import NiFlash from "@/icons/nexture/ni-flash";
import NiPen from "@/icons/nexture/ni-pen";
import NiPlus from "@/icons/nexture/ni-plus";
import { archiveQuickReply, saveQuickReply } from "@/lib/whatsapp/attendance-actions";
import type { QuickReply } from "@/lib/whatsapp/conversations";

/** A shortcut as the database keeps it: lower-case letters, digits and hyphens, after the slash. */
const SHORTCUT = /^[a-z0-9][a-z0-9-]{1,39}$/;
const BODY_MAX = 1000;

/** What a refusal of `save_quick_reply` says, beside the field it is about. */
const ERROR_KEY: Record<string, { field: "shortcut" | "body" | null; key: string }> = {
  invalid_shortcut: { field: "shortcut", key: "inbox-quick-error-shortcut" },
  shortcut_taken: { field: "shortcut", key: "inbox-quick-error-taken" },
  invalid_body: { field: "body", key: "inbox-quick-error-body" },
};

/** A shortcut as typed, the way it is kept: no slash, lower case, a space a hyphen. */
const shortcutOf = (typed: string) =>
  typed.trim().replace(/^\/+/, "").toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, "-");

/**
 * The firm's quick replies (0327): what the team repeats in its conversations, written once and called by its word
 * after a slash in the composer. Kept here, in a panel of the attendance screen, until the Atendente page (round 3 of
 * M7) holds them; any person of the firm keeps them, and taking one out frees its word.
 */
export default function QuickRepliesPanel({
  open,
  replies,
  writable,
  onClose,
  onChanged,
}: {
  open: boolean;
  replies: QuickReply[];
  writable: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const t = useTranslations("product");
  const [editing, setEditing] = useState<{ id: string | null; shortcut: string; body: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: "shortcut" | "body" | null; text: string } | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  const close = () => {
    if (busy) return;
    setEditing(null);
    setRemoving(null);
    setError(null);
    setSaid(null);
    onClose();
  };

  const save = async () => {
    if (!editing || busy) return;
    const shortcut = shortcutOf(editing.shortcut);
    if (!SHORTCUT.test(shortcut)) {
      setError({ field: "shortcut", text: t("inbox-quick-error-shortcut") });
      return;
    }
    if (editing.body.trim() === "" || editing.body.length > BODY_MAX) {
      setError({ field: "body", text: t("inbox-quick-error-body") });
      return;
    }
    setBusy(true);
    setError(null);
    const result = await saveQuickReply({ id: editing.id, shortcut, body: editing.body }).catch(() => ({
      ok: false,
      code: "failed",
    }));
    setBusy(false);
    if (!result.ok) {
      const known = ERROR_KEY[result.code];
      setError({ field: known?.field ?? null, text: t(known?.key ?? "inbox-quick-error") });
      return;
    }
    setSaid(t(editing.id ? "inbox-quick-saved" : "inbox-quick-created", { shortcut }));
    setEditing(null);
    onChanged();
  };

  const archive = async (reply: QuickReply) => {
    setBusy(true);
    setError(null);
    const result = await archiveQuickReply(reply.id).catch(() => ({ ok: false, code: "failed" }));
    setBusy(false);
    setRemoving(null);
    if (!result.ok) {
      setError({ field: null, text: t("inbox-quick-error") });
      return;
    }
    setSaid(t("inbox-quick-archived", { shortcut: reply.shortcut }));
    onChanged();
  };

  if (editing) {
    return (
      <SidePanel
        open={open}
        onClose={close}
        closeLabel={t("inbox-quick-close")}
        title={editing.id ? t("inbox-quick-edit-title") : t("inbox-quick-new-title")}
        description={t("inbox-quick-edit-description")}
        icon={<NiFlash size="medium" />}
        busy={busy}
        onSubmit={() => void save()}
        actions={
          <>
            <Button type="submit" variant="contained" disabled={busy}>
              {t("inbox-quick-save")}
            </Button>
            <Button
              variant="text"
              color="grey"
              disabled={busy}
              onClick={() => {
                setEditing(null);
                setError(null);
              }}
            >
              {t("inbox-quick-back")}
            </Button>
          </>
        }
      >
        <FormControl fullWidth variant="standard" className="outlined" error={error?.field === "shortcut"}>
          <FormLabel component="label" htmlFor="inbox-quick-shortcut">
            {t("inbox-quick-shortcut")}
          </FormLabel>
          <Input
            id="inbox-quick-shortcut"
            value={editing.shortcut}
            onChange={(event) => {
              setEditing({ ...editing, shortcut: event.target.value });
              setError(null);
            }}
            disabled={busy}
            startAdornment={<InputAdornment position="start">/</InputAdornment>}
            inputProps={{ maxLength: 41, autoCapitalize: "none", spellCheck: false }}
            aria-describedby="inbox-quick-shortcut-help"
          />
          <FormHelperText id="inbox-quick-shortcut-help">
            {error?.field === "shortcut" ? error.text : t("inbox-quick-shortcut-help")}
          </FormHelperText>
        </FormControl>
        <FormControl fullWidth variant="standard" className="outlined" error={error?.field === "body"}>
          <FormLabel component="label" htmlFor="inbox-quick-body">
            {t("inbox-quick-body")}
          </FormLabel>
          <Input
            id="inbox-quick-body"
            multiline
            minRows={4}
            maxRows={12}
            value={editing.body}
            onChange={(event) => {
              setEditing({ ...editing, body: event.target.value });
              setError(null);
            }}
            disabled={busy}
            inputProps={{ maxLength: BODY_MAX }}
            aria-describedby="inbox-quick-body-help"
          />
          <FormHelperText id="inbox-quick-body-help">
            {error?.field === "body" ? error.text : t("inbox-quick-body-help")}
          </FormHelperText>
        </FormControl>
        {error && error.field === null ? (
          <Alert severity="error" className="neutral bg-background-paper/60!">
            {error.text}
          </Alert>
        ) : null}
      </SidePanel>
    );
  }

  return (
    <SidePanel
      open={open}
      onClose={close}
      closeLabel={t("inbox-quick-close")}
      title={t("inbox-quick-title")}
      description={t("inbox-quick-description")}
      icon={<NiFlash size="medium" />}
      busy={busy}
      actions={
        writable ? (
          <Button
            variant="contained"
            startIcon={<NiPlus size="small" />}
            onClick={() => {
              setSaid(null);
              setEditing({ id: null, shortcut: "", body: "" });
            }}
          >
            {t("inbox-quick-new")}
          </Button>
        ) : undefined
      }
    >
      {said ? (
        <Alert
          severity="success"
          role="status"
          className="neutral bg-background-paper/60!"
          onClose={() => setSaid(null)}
        >
          {said}
        </Alert>
      ) : null}
      {error ? (
        <Alert severity="error" className="neutral bg-background-paper/60!" onClose={() => setError(null)}>
          {error.text}
        </Alert>
      ) : null}
      {replies.length === 0 ? (
        <EmptyState
          illustration={<IllustrationSupport />}
          title={t("inbox-quick-empty-title")}
          description={t("inbox-quick-empty-body")}
          framed={false}
          titleAs="h3"
        />
      ) : (
        <List disablePadding className="flex flex-col gap-1">
          {replies.map((reply) => (
            <ListItem
              key={reply.id}
              disablePadding
              className="border-grey-100 flex flex-col items-stretch gap-1 border-b py-3"
            >
              <Box className="flex items-start gap-2">
                <Box className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <Typography variant="subtitle2" component="p" className="mb-0">
                    /{reply.shortcut}
                  </Typography>
                  <Typography variant="body2" className="text-text-secondary line-clamp-3 whitespace-pre-wrap">
                    {reply.body}
                  </Typography>
                </Box>
                {writable ? (
                  <QuickActions
                    label={t("inbox-quick-more", { shortcut: reply.shortcut })}
                    actions={[
                      {
                        key: "edit",
                        label: t("inbox-quick-edit"),
                        icon: <NiPen size="small" />,
                        onClick: () => {
                          setSaid(null);
                          setEditing({ id: reply.id, shortcut: reply.shortcut, body: reply.body });
                        },
                      },
                      {
                        key: "archive",
                        label: t("inbox-quick-archive"),
                        icon: <NiArchive size="small" />,
                        onClick: () => setRemoving(reply.id),
                      },
                    ]}
                  />
                ) : null}
              </Box>
              {removing === reply.id ? (
                <Box className="bg-grey-25 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2">
                  <Typography variant="body2" className="text-text-primary min-w-0 flex-1">
                    {t("inbox-quick-archive-confirm", { shortcut: reply.shortcut })}
                  </Typography>
                  <Button
                    size="small"
                    variant="contained"
                    color="primary"
                    disabled={busy}
                    onClick={() => void archive(reply)}
                  >
                    {t("inbox-quick-archive")}
                  </Button>
                  <Button size="small" variant="text" color="grey" disabled={busy} onClick={() => setRemoving(null)}>
                    {t("inbox-quick-back")}
                  </Button>
                </Box>
              ) : null}
            </ListItem>
          ))}
        </List>
      )}
    </SidePanel>
  );
}
