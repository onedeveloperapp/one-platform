import { Frame } from "../../c/[token]/client-frame";
import ApplyForm from "./apply-form";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { Paper, Typography } from "@mui/material";

import { createAnonClient } from "@/lib/public-content";
import { drawsOnLight } from "@flyee/documents/brand";

/**
 * A firm's vacancy, by its public link (migration 0324): whoever applies has no account; the page carries the firm's
 * name and colour, never the platform's, loads no tracker and sends no referrer. It asks the name, the e-mail, the
 * WhatsApp and the résumé, and the agreement to the talent bank unticked; it asks nothing a selection may not ask.
 */
export const metadata: Metadata = {
  title: { absolute: "Vaga" },
  description: null,
  icons: { icon: [{ url: "data:," }], apple: [] },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

export default async function VacancyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTranslations("product");
  const anon = createAnonClient();
  const { data } = anon ? await anon.rpc("vacancy_public", { target_token: token }) : { data: null as unknown };
  const vacancy = (data ?? null) as {
    title?: string;
    about?: string | null;
    firm?: string;
    brand_color?: string | null;
  } | null;
  if (!vacancy?.title) {
    return (
      <Frame>
        <Paper elevation={0} className="bg-background-paper rounded-4xl px-6 py-10 sm:px-12">
          <Typography variant="h1" component="h1" className="mb-3">
            {t("vaga-missing-title")}
          </Typography>
          <Typography variant="body1">{t("vaga-missing-body")}</Typography>
        </Paper>
      </Frame>
    );
  }
  const color = vacancy.brand_color && drawsOnLight(vacancy.brand_color) ? vacancy.brand_color : null;
  return (
    <Frame>
      <Paper elevation={0} className="bg-background-paper flex flex-col gap-6 rounded-4xl px-6 py-10 sm:px-12">
        <div className="flex flex-col gap-2">
          <Typography variant="subtitle2" component="p" style={color ? { color } : undefined}>
            {vacancy.firm}
          </Typography>
          <Typography variant="h1" component="h1">
            {vacancy.title}
          </Typography>
          {vacancy.about ? <Typography variant="body1">{vacancy.about}</Typography> : null}
        </div>
        <ApplyForm token={token} />
      </Paper>
    </Frame>
  );
}
