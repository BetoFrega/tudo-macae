/**
 * Follows the blog list's grid columns; from 640px the container has a fixed width per breakpoint.
 *
 * A phone with 2.5 or more device pixels per CSS pixel asks for 69% of the card, about two image pixels per CSS pixel:
 * at density 3, a 390 px phone takes the 750 px cover and a 430 px phone the 828 px one.
 *
 * Page zoom raises the density and narrows the viewport, and Firefox also divides the screen by it, so each condition
 * keeps the full cover for a reader who zooms in. Below 360px the viewport is a zoomed phone's: one of density 2 only
 * reaches 2.5 at 125%, when even a 440 px phone falls to 352px. Zoom keeps the screen's shape, and only a phone's is
 * twice as tall as wide, which leaves tablets and laptops out.
 *
 * A plain `vw` length here would drop the 384 px cover from the srcset, which density 1 desktops use.
 */
export const cardImageSizes = "(min-width: 1536px) 483px, (min-width: 1280px) 398px, (min-width: 1024px) 313px, (min-width: 768px) 354px, (min-width: 640px) 290px, (min-width: 360px) and (max-device-aspect-ratio: 1/2) and (min-resolution: 2.5dppx) calc((100vw - 2rem) * 0.69), calc(100vw - 2rem)";
