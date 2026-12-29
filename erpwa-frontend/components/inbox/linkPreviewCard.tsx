"use client";

import { useLayoutEffect, useState } from "react";
import { useLinkPreview } from "@/hooks/useLinkPreview";

interface Props {
  url: string;
  /** Called when the card appears, as that makes the message taller. */
  onAppear: () => void;
}

/** The page's picture, title and address above a message, as in WhatsApp. */
export default function LinkPreviewCard({ url, onAppear }: Props) {
  const preview = useLinkPreview(url);
  const [failedImage, setFailedImage] = useState<string | null>(null);

  const isShown = !!preview;
  useLayoutEffect(() => {
    if (isShown) onAppear();
    // Only when it appears, not whenever the parent draws again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isShown]);

  if (!preview) return null;

  const image = preview.image !== failedImage ? preview.image : null;
  const picture = image && (
    // eslint-disable-next-line @next/next/no-img-element -- can be on any website
    <img
      src={image}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedImage(image)}
      className={
        preview.isLargeImage
          ? "aspect-[1.91/1] w-full object-cover"
          : "w-20 shrink-0 self-stretch object-cover"
      }
    />
  );

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`flex w-75 min-w-full max-w-full overflow-hidden rounded-md bg-black/5 transition-colors hover:bg-black/10 dark:bg-black/20 dark:hover:bg-black/30 ${
        preview.isLargeImage ? "flex-col" : "min-h-20"
      }`}
    >
      {picture}
      <span className="min-w-0 flex-1 px-3 py-2">
        <span className="line-clamp-2 text-sm font-medium break-words">
          {preview.title}
        </span>
        {preview.description && (
          <span className="mt-0.5 line-clamp-2 text-xs break-words text-wa-date">
            {preview.description}
          </span>
        )}
        <span className="mt-1 block truncate text-xs text-wa-date">
          {new URL(url).hostname.replace(/^www\./, "")}
        </span>
      </span>
    </a>
  );
}
