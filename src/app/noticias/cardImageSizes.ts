/**
 * Viewport width in px and density of the phones that take the smaller cover. No pair multiplies to less than 1,068
 * device pixels: a high-density phone's 1,080 px screen, with 1% of slack for rounded widths and densities. Page zoom
 * trades one factor for the other and keeps the product, so it never brings in a phone with fewer device pixels. A
 * single density limit would: a density 2 phone reaches 2.5 at 125%.
 */
const highDensityPhones = [[411, 2.6], [392, 2.75], [384, 2.8], [360, 3]];

/**
 * Leaves out the screens that page zoom makes look like a phone's. Firefox divides the screen by the zoom, so the screen's
 * width alone is not enough:
 * - tablets and laptops are less than twice as tall as wide, a shape that zoom keeps;
 * - a monitor turned to portrait has a mouse or is wider than 1,417 device pixels, the product of the two maximums.
 *
 * Touch screens 1,068 to 1,417 device pixels wide and twice as tall stay in when system scale times page zoom gives a
 * density of 2.6 to 3.15, since no media feature tells them from an unzoomed phone:
 * - a phone set to a lower density than that, in any browser if its screen is up to 450px wide, else only in Firefox;
 * - a monitor turned to portrait, in Firefox.
 */
const phoneScreen = "(pointer: coarse) and (max-device-aspect-ratio: 1/2) and (max-device-width: 450px) and (max-resolution: 3.15dppx)";

/**
 * Follows the blog list's grid columns; from 640px the container has a fixed width per breakpoint.
 *
 * A high-density phone asks for 69% of the card, about two image pixels per CSS pixel: at density 3, a 390 px phone
 * takes the 750 px cover and a 430 px phone the 828 px one.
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
    `${phoneScreen} and (min-width: ${width}px) and (min-resolution: ${density}dppx) calc((100vw - 2rem) * 0.69)`),
  "calc(100vw - 2rem)",
].join(", ");
