import alegreya from "@fontsource/alegreya/files/alegreya-latin-400-normal.woff2?url";
import caveat from "@fontsource/caveat/files/caveat-latin-400-normal.woff2?url";
import cormorantGaramond from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-400-normal.woff2?url";
import crimsonPro from "@fontsource/crimson-pro/files/crimson-pro-latin-400-normal.woff2?url";
import ebGaramond from "@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff2?url";
import ibmPlexSans from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2?url";
import inter from "@fontsource/inter/files/inter-latin-400-normal.woff2?url";
import jetbrainsMono from "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url";
import lato from "@fontsource/lato/files/lato-latin-400-normal.woff2?url";
import libreBaskerville from "@fontsource/libre-baskerville/files/libre-baskerville-latin-400-normal.woff2?url";
import literata from "@fontsource/literata/files/literata-latin-400-normal.woff2?url";
import lobster from "@fontsource/lobster/files/lobster-latin-400-normal.woff2?url";
import lora from "@fontsource/lora/files/lora-latin-400-normal.woff2?url";
import merriweather from "@fontsource/merriweather/files/merriweather-latin-400-normal.woff2?url";
import montserrat from "@fontsource/montserrat/files/montserrat-latin-400-normal.woff2?url";
import nunito from "@fontsource/nunito/files/nunito-latin-400-normal.woff2?url";
import openSans from "@fontsource/open-sans/files/open-sans-latin-400-normal.woff2?url";
import pacifico from "@fontsource/pacifico/files/pacifico-latin-400-normal.woff2?url";
import playfairDisplay from "@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff2?url";
import roboto from "@fontsource/roboto/files/roboto-latin-400-normal.woff2?url";
import sourceSerif4 from "@fontsource/source-serif-4/files/source-serif-4-latin-400-normal.woff2?url";
import workSans from "@fontsource/work-sans/files/work-sans-latin-400-normal.woff2?url";

export interface Font {
  id: string;
  url: string;
}

const CATALOG_URL = "https://api.fontsource.org/v1/fonts";

interface CatalogFont {
  id: string;
  type: string;
  subsets: string[];
  weights: number[];
  styles: string[];
}

/** Google Fonts pinned by the lockfile, so the default run needs no network. */
export const pinnedFonts: Font[] = [
  { id: "alegreya", url: alegreya },
  { id: "caveat", url: caveat },
  { id: "cormorant-garamond", url: cormorantGaramond },
  { id: "crimson-pro", url: crimsonPro },
  { id: "eb-garamond", url: ebGaramond },
  { id: "ibm-plex-sans", url: ibmPlexSans },
  { id: "inter", url: inter },
  { id: "jetbrains-mono", url: jetbrainsMono },
  { id: "lato", url: lato },
  { id: "libre-baskerville", url: libreBaskerville },
  { id: "literata", url: literata },
  { id: "lobster", url: lobster },
  { id: "lora", url: lora },
  { id: "merriweather", url: merriweather },
  { id: "montserrat", url: montserrat },
  { id: "nunito", url: nunito },
  { id: "open-sans", url: openSans },
  { id: "pacifico", url: pacifico },
  { id: "playfair-display", url: playfairDisplay },
  { id: "roboto", url: roboto },
  { id: "source-serif-4", url: sourceSerif4 },
  { id: "work-sans", url: workSans },
];

/** Every Google Font with a regular Latin face, from Fontsource's catalog and CDN. */
export const getCatalogFonts = async (): Promise<Font[]> => {
  const catalog: CatalogFont[] = await (await fetch(CATALOG_URL)).json();
  return catalog
    .filter(
      (font) =>
        font.type === "google" &&
        font.subsets.includes("latin") &&
        font.weights.includes(400) &&
        font.styles.includes("normal"),
    )
    .map((font) => ({
      id: font.id,
      url: `https://cdn.jsdelivr.net/fontsource/fonts/${font.id}@latest/latin-400-normal.woff2`,
    }));
};
