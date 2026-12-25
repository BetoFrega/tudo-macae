"use client";

import { presentAdText } from "@tudomacae/ads/adText";
import { ImageOff } from "lucide-react";
import { useState } from "react";
import type { AdImage } from "@tudomacae/ads/types";
import { PublicImage } from "@/integrations/public-images/PublicImage";

/**
 * `object-contain` shows a 4:3 photo at three quarters of the viewer and a taller one narrower still, so a dense
 * screen requests it for part of the viewer. Each part times its lowest density still covers the viewer, so a wide
 * photo that fills it never gets fewer image pixels than CSS pixels. 36rem is half a rem short, which
 * the next candidate makes up.
 *
 * The breakpoints and the 58rem cap mirror the ad page's grid in `rem`, so they follow the reader's font size. At 58rem
 * the viewer stops growing; 25rem there keeps the 828 px candidate on a density 2 screen, where 26rem would skip it.
 */
const viewerPhotoSizes = [
  "(min-width: 58rem) and (min-resolution: 1.5dppx) 25rem",
  "(min-width: 58rem) and (min-resolution: 1.25dppx) 30rem",
  "(min-width: 58rem) 36rem",
  "(min-width: 48rem) and (min-resolution: 1.5dppx) 47vw",
  "(min-width: 48rem) 63vw",
  "(min-resolution: 1.5dppx) 70vw",
  "100vw",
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
