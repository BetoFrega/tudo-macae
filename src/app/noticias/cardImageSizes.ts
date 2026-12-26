import { highDensityPhoneSizes } from "@/integrations/public-images/highDensityPhoneSizes";

/**
 * Follows the blog list's grid columns; from 640px the container has a fixed width per breakpoint.
 *
 * A high-density phone takes about two image pixels per CSS pixel: at density 3, a 390 px phone takes
 * the 750 px cover and a 430 px phone the 828 px one.
 *
 * A plain `vw` length here would drop the 384 px cover from the srcset, which density 1 desktops use.
 */
export const cardImageSizes = [
  "(min-width: 1536px) 483px",
  "(min-width: 1280px) 398px",
  "(min-width: 1024px) 313px",
  "(min-width: 768px) 354px",
  "(min-width: 640px) 290px",
  ...highDensityPhoneSizes("100vw - 2rem"),
  "calc(100vw - 2rem)",
].join(", ");
