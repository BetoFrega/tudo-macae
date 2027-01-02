import { highDensityPhoneSizes } from "@/integrations/public-images/highDensityPhoneSizes";

/** The article fills the page container, up to its own 960 px. From 640px the container has a fixed width per breakpoint. */
export const articlePhotoSizes = [
  "(min-width: 1024px) 960px",
  "(min-width: 768px) 736px",
  "(min-width: 640px) 608px",
  ...highDensityPhoneSizes("100vw - 2rem"),
  "calc(100vw - 2rem)",
].join(", ");
