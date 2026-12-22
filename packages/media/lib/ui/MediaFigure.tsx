import type { ComponentProps } from "react";
import { MediaVisual } from "./MediaVisual";
import styles from "./MediaFigure.module.css";

export { MediaVisual } from "./MediaVisual";

export function MediaFigure({ children, caption, credit, creditFocusable, visualClassName, ...props }: ComponentProps<"figure"> & {
  caption?: string | undefined;
  credit?: string | undefined;
  creditFocusable?: boolean | undefined;
  visualClassName?: string | undefined;
}) {
  return (
    <figure {...props}>
      <MediaVisual credit={credit} creditFocusable={creditFocusable} className={visualClassName}>{children}</MediaVisual>
      {caption?.trim()
        ? (
            <figcaption className={styles.caption}>
              <span className="block" data-media-caption>{caption}</span>
            </figcaption>
          )
        : null}
    </figure>
  );
}
