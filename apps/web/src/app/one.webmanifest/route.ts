import { BRAND } from "@/brand";

/**
 * The manifest of ONE installed on a phone or a computer (M7 of the plan, item A, round 1: the attendance on the
 * phone, with the browser's notices). Linked from the logged area only (`app/(dashboard)/layout.tsx`), it opens on the
 * attendance screen. Static: it reads no session, and the middleware lets it through as it does an image.
 */
export const dynamic = "force-static";

export function GET() {
  return new Response(
    JSON.stringify({
      id: "/atendimento",
      name: BRAND.name,
      short_name: BRAND.name,
      description: BRAND.tagline,
      lang: "pt-BR",
      start_url: "/atendimento",
      scope: "/",
      display: "standalone",
      icons: [
        { src: "/brand/one-mark-192.png", sizes: "192x192", type: "image/png" },
        { src: BRAND.mark, sizes: "512x512", type: "image/png" },
      ],
    }),
    { headers: { "Content-Type": "application/manifest+json; charset=utf-8" } },
  );
}
