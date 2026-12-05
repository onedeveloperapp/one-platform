"use client";

import { useTranslations } from "next-intl";

import { Box, Typography } from "@mui/material";

import MeetingLines, { hasMeetings } from "@/components/meetings/meeting-lines";
import InfoHint from "@/components/product/info-hint";
import type { ContactMeetings } from "@/lib/conversations/meetings";

/**
 * "Reunião com o advogado" on the contact's card (0350, the canvas the owner agreed with on 2026-12-04): the client's
 * meetings and the cases of theirs paused until one, each with its one act (`MeetingLines`, shared with the case's
 * card). Nothing at all when the contact has none of them.
 */
export default function MeetingSection({
  meetings,
  client,
  lawyers,
  writable,
  onChanged,
}: {
  meetings: ContactMeetings | null;
  /** The client's first name. */
  client: string;
  lawyers: { id: string; name: string }[];
  writable: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations("product");

  if (meetings === null) {
    return (
      <Box className="border-grey-100 border-t pt-3">
        <Typography variant="body2" className="text-text-secondary">
          {t("meeting-section-error")}
        </Typography>
      </Box>
    );
  }
  if (!hasMeetings(meetings)) return null;

  return (
    <Box
      component="section"
      aria-labelledby="inbox-contact-meeting"
      className="border-grey-100 flex flex-col gap-2 border-t pt-3"
    >
      <Box className="flex items-center gap-1">
        <Typography id="inbox-contact-meeting" variant="subtitle2" component="h3" className="mb-0">
          {t("meeting-section-title")}
        </Typography>
        <InfoHint label={t("meeting-section-hint")} />
      </Box>
      <MeetingLines meetings={meetings} client={client} lawyers={lawyers} writable={writable} onChanged={onChanged} />
    </Box>
  );
}
