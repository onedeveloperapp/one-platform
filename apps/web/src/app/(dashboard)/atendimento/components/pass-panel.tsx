"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Alert,
  Box,
  Button,
  FormControl,
  FormControlLabel,
  FormLabel,
  Input,
  Radio,
  RadioGroup,
  Typography,
} from "@mui/material";

import SidePanel from "@/components/product/side-panel";
import NiArrowLeftRight from "@/icons/nexture/ni-arrow-left-right";
import { firstNameOf } from "@/lib/cases/cases";
import { passConversation } from "@/lib/whatsapp/attendance-actions";
import { type ConversationSummary, sendErrorKey, type TeamPerson } from "@/lib/whatsapp/conversations";

/** The longest note left for who receives the conversation (the function keeps the same). */
const NOTE_MAX = 500;

/**
 * "Passar para" (the canvas the owner approved on 2026-12-03): the conversation goes to a colleague, who is told on the
 * bell and in their browser, with the note left for them. Each person says what they are to the case and how many
 * conversations they hold now, so the conversation goes to who can take it.
 */
export default function PassPanel({
  open,
  conversation,
  team,
  me,
  lawyer,
  caseSeq,
  onClose,
  onPassed,
}: {
  open: boolean;
  conversation: ConversationSummary;
  team: TeamPerson[];
  me: string;
  /** The lawyer of the person's latest case, said as such in the list. */
  lawyer: { id: string; name: string } | null;
  caseSeq: number | null;
  onClose: () => void;
  /** Passed: the screen says to whom, and reads itself again. */
  onPassed: (name: string) => void;
}) {
  const t = useTranslations("product");
  const [chosen, setChosen] = useState<string>("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Never the reader (that is "Assumir"), nor who holds it already.
  const people = team.filter((person) => person.id !== me && person.id !== conversation.holderId);
  const person = people.find((item) => item.id === chosen) ?? null;

  const close = () => {
    if (busy) return;
    setChosen("");
    setNote("");
    setError(null);
    onClose();
  };

  const submit = async () => {
    if (!person || busy) return;
    setBusy(true);
    setError(null);
    const result = await passConversation({ conversationId: conversation.id, personId: person.id, note }).catch(() => ({
      ok: false,
      code: "failed",
    }));
    setBusy(false);
    if (!result.ok) {
      setError(result.code === "person_not_found" ? t("inbox-pass-error-person") : t(sendErrorKey(result.code)));
      return;
    }
    setChosen("");
    setNote("");
    onPassed(person.name);
  };

  const lineOf = (item: TeamPerson): string => {
    const what =
      lawyer && item.id === lawyer.id && caseSeq !== null
        ? t("inbox-pass-case-lawyer", { seq: caseSeq })
        : item.firmFunction
          ? t(`team-function-${item.firmFunction}`)
          : null;
    const holding = t("inbox-pass-holding", { count: item.holding });
    return what ? `${what} · ${holding}` : holding;
  };

  return (
    <SidePanel
      open={open}
      onClose={close}
      closeLabel={t("inbox-pass-close")}
      title={t("inbox-pass-title")}
      description={t("inbox-pass-description")}
      icon={<NiArrowLeftRight size="medium" />}
      busy={busy}
      onSubmit={() => void submit()}
      actions={
        <>
          <Button type="submit" variant="contained" disabled={!person || busy}>
            {person ? t("inbox-pass-submit", { name: firstNameOf(person.name) }) : t("inbox-pass-submit-none")}
          </Button>
          <Button variant="text" color="grey" onClick={close} disabled={busy}>
            {t("inbox-pass-cancel")}
          </Button>
        </>
      }
    >
      {people.length === 0 ? (
        <Typography variant="body2" className="text-text-secondary">
          {t("inbox-pass-nobody")}
        </Typography>
      ) : (
        <FormControl component="fieldset" variant="standard">
          <FormLabel component="legend" className="mb-1">
            {t("inbox-pass-who")}
          </FormLabel>
          <RadioGroup
            name="inbox-pass-person"
            value={chosen}
            onChange={(event) => {
              setChosen(event.target.value);
              setError(null);
            }}
            className="gap-1"
          >
            {people.map((item) => (
              <FormControlLabel
                key={item.id}
                value={item.id}
                control={<Radio />}
                disabled={busy}
                className="items-start"
                label={
                  <Box className="flex flex-col py-1.5">
                    <Typography variant="body1" component="span" className="text-text-primary font-semibold">
                      {item.name}
                    </Typography>
                    <Typography variant="body2" component="span" className="text-text-secondary">
                      {lineOf(item)}
                    </Typography>
                  </Box>
                }
              />
            ))}
          </RadioGroup>
        </FormControl>
      )}
      <FormControl fullWidth variant="standard" className="outlined">
        <FormLabel component="label" htmlFor="inbox-pass-note">
          {t("inbox-pass-note")}
        </FormLabel>
        <Input
          id="inbox-pass-note"
          multiline
          minRows={2}
          maxRows={6}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          disabled={busy}
          inputProps={{ maxLength: NOTE_MAX }}
        />
      </FormControl>
      {error ? (
        <Alert severity="error" className="neutral bg-background-paper/60!">
          {error}
        </Alert>
      ) : null}
    </SidePanel>
  );
}
