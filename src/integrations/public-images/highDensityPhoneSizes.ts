/**
 * Viewport width in px and density of the phones that take the smaller photo. No pair multiplies to less than 1,068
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
 * `sizes` entries that make a high-density phone ask for 69% of `width`, about two image pixels per CSS pixel. Put them
 * after the wider breakpoints and before the entry for the other phones.
 *
 * `width` is wrapped in `calc()`: a plain `vw` length would drop the candidates below 640 px from the srcset.
 */
export function highDensityPhoneSizes(width: string): string[] {
  return highDensityPhones.map(([minWidth, density]) =>
    `${phoneScreen} and (min-width: ${minWidth}px) and (min-resolution: ${density}dppx) calc((${width}) * 0.69)`);
}
