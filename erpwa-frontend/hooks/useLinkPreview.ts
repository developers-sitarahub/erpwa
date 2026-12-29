"use client";

import { useEffect, useState } from "react";
import api from "@/lib/api";

export interface LinkPreview {
  title: string;
  description: string;
  image: string | null;
  isLargeImage: boolean;
}

// Kept while the app is open, so reopening a chat shows its previews at once
const previews = new Map<string, LinkPreview | null>();
const requests = new Map<string, Promise<void>>();

function loadPreview(url: string) {
  const request =
    requests.get(url) ??
    api
      .post<{ preview: LinkPreview | null }>("/inbox/link-preview", { url })
      .then(({ data }) => void previews.set(url, data.preview))
      .catch(() => {}) // The link itself still works without a preview
      .finally(() => requests.delete(url));
  requests.set(url, request);
  return request;
}

/** What the linked page says about itself, or null until known. */
export function useLinkPreview(url: string) {
  const [, setLoadedUrl] = useState("");

  useEffect(() => {
    if (previews.has(url)) return;
    let isCurrent = true;
    loadPreview(url).then(() => isCurrent && setLoadedUrl(url));
    return () => {
      isCurrent = false;
    };
  }, [url]);

  return previews.get(url) ?? null;
}
