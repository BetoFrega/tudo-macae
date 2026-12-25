"use client";

import { presentAdText } from "@tudomacae/ads/adText";
import { ImageOff } from "lucide-react";
import { useState } from "react";
import type { AdImage } from "@tudomacae/ads/types";
import { PublicImage } from "@/integrations/public-images/PublicImage";

/**
 * `object-contain` shows a 4:3 photo at three quarters of the viewer and a taller one narrower still, so a dense
 * screen requests it for part of the viewer. Each part times its lowest density still covers the viewer, so a wide
 * photo that fills it never gets fewer image pixels than CSS pixels.
 *
 * The page's `container` and grid step at `rem` breakpoints and stay fixed between them, so each length here is fixed
 * too. A viewport length would grow past the viewer and skip the candidate that already covers it.
 * The 2px are the viewer's border: counting them would also skip that candidate at some densities.
 *
 * `calc(…vw)` keeps the small candidates: the image component drops every width below the smallest plain `vw` it reads.
 */
const viewerPhotoSizes = [
  "(min-width: 64rem) and (min-resolution: 1.5dppx) 25rem",
  "(min-width: 64rem) and (min-resolution: 1.25dppx) 30rem",
  "(min-width: 64rem) and (min-resolution: 1.05dppx) 35rem",
  "(min-width: 64rem) calc(110rem / 3 - 2px)",
  "(min-width: 48rem) and (min-resolution: 1.5dppx) 21rem",
  "(min-width: 48rem) calc(30rem - 2px)",
  "(min-width: 40rem) and (min-resolution: 1.5dppx) 27rem",
  "(min-width: 40rem) calc(38rem - 2px)",
  "(min-resolution: 1.5dppx) calc(70vw)",
  "calc(100vw)",
].join(", ");

interface AdGalleryProps {
  images: (AdImage & { url: string })[];
  title: string;
}

export function AdGallery({ images, title }: AdGalleryProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  if (!images || images.length === 0) {
    return (
      <div className={`
        flex aspect-video w-full flex-col items-center justify-center rounded-lg
        bg-muted p-8 text-muted-foreground
      `}
      >
        <ImageOff className="mb-4 size-12" />
        <p>Este anúncio não possui fotos.</p>
      </div>
    );
  }

  const selectedImage = images[selectedIndex];

  return (
    <div className="space-y-4">
      {/* Main Viewer */}
      <div className={`
        relative aspect-video w-full overflow-hidden rounded-lg border
        bg-black/5
      `}
      >
        <PublicImage
          src={selectedImage.url}
          alt={selectedImage.title || title}
          fill
          loading="eager"
          className="object-contain"
          sizes={viewerPhotoSizes}
        />
        {(selectedImage.title || selectedImage.description) && (
          <div className={`
            absolute inset-x-0 bottom-0 bg-black/60 p-4 text-white
            backdrop-blur-sm
          `}
          >
            {selectedImage.title && (
              <h3 className="text-lg font-semibold">{selectedImage.title}</h3>
            )}
            {selectedImage.description && (
              <p className="text-sm opacity-90">{presentAdText(selectedImage.description)}</p>
            )}
          </div>
        )}
      </div>

      {/* Thumbnails */}
      {images.length > 1 && (
        <div className="grid grid-cols-4 gap-4">
          {images.map((image, index) => (
            <button
              key={image.id}
              onClick={() => setSelectedIndex(index)}
              className={`
                relative aspect-square overflow-hidden rounded-md border-2
                transition-all
                ${
            index === selectedIndex
              ? "border-primary ring-2 ring-primary/20"
              : `
                border-transparent
                hover:border-primary/50
              `
            }
              `}
            >
              <PublicImage
                src={image.url}
                alt={image.title || `Foto ${index + 1}`}
                width={100}
                height={100}
                className="object-cover"
                loading="lazy"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
