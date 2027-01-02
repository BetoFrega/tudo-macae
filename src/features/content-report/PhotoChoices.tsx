"use client";

import { PublicImage } from "@/integrations/public-images/PublicImage";

/** The public address serves a photo off the site only to who manages its content. */
const photoSource = (path: string) => `/api/classifieds/photos/public/${encodeURIComponent(path)}`;

/** Each photo with its own box, numbered as the label of both. */
export function PhotoChoices({ legend, hint, action, photos, chosen, onChange }: { legend: string; hint?: string; action: string; photos: string[]; chosen: string[]; onChange: (chosen: string[]) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 font-semibold">{legend}</legend>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      {/* The minimum is in rem, so enlarged text leaves one column. */}
      <ul className="
        grid grid-cols-[repeat(auto-fill,minmax(min(100%,8rem),1fr))] gap-3
      "
      >
        {photos.map((path, index) => (
          <li key={path}>
            <label className="
              flex h-full cursor-pointer flex-col gap-2 rounded-md border
              border-border p-2
              has-checked:border-primary has-checked:bg-primary/5
              has-focus-visible:outline-2 has-focus-visible:outline-offset-2
            "
            >
              <span className="
                relative block aspect-square overflow-hidden rounded-sm bg-muted
              "
              >
                <PublicImage
                  src={photoSource(path)}
                  alt={`Foto ${index + 1}`}
                  fill
                  sizes="(max-width: 640px) 45vw, 200px"
                  className="object-cover"
                />
              </span>
              <span className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  name="photos"
                  className="size-4 shrink-0 accent-primary"
                  checked={chosen.includes(path)}
                  onChange={event => onChange(event.target.checked ? [...chosen, path] : chosen.filter(photo => photo !== path))}
                />
                <span className="text-sm">{`${action} a foto ${index + 1}`}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
