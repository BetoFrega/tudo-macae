/**
 * Viewport width in px and density of the phones that take the smaller cover. No pair multiplies to less than 1,068
 * device pixels: a high-density phone's 1,080 px screen, with 1% of slack for rounded widths and densities. Page zoom
 * trades one factor for the other and keeps the product, so it never brings in a phone with fewer device pixels. A
 * single density limit would: a density 2 phone reaches 2.5 at 125%.
 */
const highDensityPhones = [[411, 2.6], [392, 2.75], [384, 2.8], [360, 3]];

/**
 * Follows the blog list's grid columns; from 640px the container has a fixed width per breakpoint.
 *
 * A high-density phone asks for 69% of the card, about two image pixels per CSS pixel: at density 3, a 390 px phone
 * takes the 750 px cover and a 430 px phone the 828 px one. Zoom keeps the screen's shape: at least twice
 * as tall as wide leaves tablets and laptops out, and touch leaves out an ultrawide monitor turned to portrait.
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
    `(pointer: coarse) and (max-device-aspect-ratio: 1/2) and (min-width: ${width}px) and (min-resolution: ${density}dppx) calc((100vw - 2rem) * 0.69)`),
  "calc(100vw - 2rem)",
].join(", ");
