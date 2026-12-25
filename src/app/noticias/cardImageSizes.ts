/**
 * Viewport width in px and density of the phones that take the smaller cover. Each pair multiplies to about 1,080
 * device pixels, the width of a high-density phone's screen. Page zoom trades one factor for the other and keeps the
 * product, so it never brings in a phone with fewer device pixels. A single density limit would: a density 2 phone
 * reaches 2.5 at 125%.
 */
const highDensityPhones = [[411, 2.6], [384, 2.75], [360, 3]];

/**
 * Follows the blog list's grid columns; from 640px the container has a fixed width per breakpoint.
 *
 * A high-density phone asks for 69% of the card, about two image pixels per CSS pixel: at density 3, a 390 px phone
 * takes the 750 px cover and a 430 px phone the 828 px one. Zoom keeps the screen's shape, and only a phone's is twice
 * as tall as wide, which leaves tablets and laptops out.
 *
 * A plain `vw` length here would drop the 384 px cover from the srcset, which density 1 desktops use.
 */
export const cardImageSizes = [
  "(min-width: 1536px) 483px",
  "(min-width: 1280px) 398px",
  "(min-width: 1024px) 313px",
  "(min-width: 768px) 354px",
  "(min-width: 640px) 290px",
  ...highDensityPhones.map(([width, density]) =>
    `(max-device-aspect-ratio: 1/2) and (min-width: ${width}px) and (min-resolution: ${density}dppx) calc((100vw - 2rem) * 0.69)`),
  "calc(100vw - 2rem)",
].join(", ");
