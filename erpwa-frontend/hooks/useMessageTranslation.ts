"use client";

import { useEffect, useState } from "react";
import { isAxiosError } from "axios";
import api from "@/lib/api";
import { needsTranslation } from "@/lib/detectLanguage";

interface Translation {
  text: string;
  sourceLanguage: string;
}

// Kept while the app is open, so a message is only paid for once
const translations = new Map<string, Translation>();
// Messages that turned out to have no translation, so the button goes away
const untranslatable = new Set<string>();

function languageName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Lets a chat bubble swap a message's text for its English translation. */
export function useMessageTranslation(
  messageId: string,
  original: string,
  isEnabled: boolean,
) {
  const cacheKey = `${messageId}:${original}`;
  const [canTranslate, setCanTranslate] = useState(false);
  const [isTranslated, setIsTranslated] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isEnabled) return;
    let isCurrent = true;
    needsTranslation(original)
      .then((needed) => isCurrent && setCanTranslate(needed))
      .catch(() => {}); // No button if the language data can't load
    return () => {
      isCurrent = false;
    };
  }, [original, isEnabled]);

  const toggle = async () => {
    setError("");
    if (isTranslated || translations.has(cacheKey)) {
      setIsTranslated(!isTranslated);
      return;
    }
    setIsLoading(true);
    try {
      const { data } = await api.post<Translation>(
        `/inbox/messages/${messageId}/translate`,
      );
      if (data.sourceLanguage === "en") {
        untranslatable.add(cacheKey);
        setError("This message is already in English.");
        return;
      }
      translations.set(cacheKey, data);
      setIsTranslated(true);
    } catch (err) {
      // 422: the language isn't supported or the message is too long
      if (isAxiosError(err) && err.response?.status === 422) {
        untranslatable.add(cacheKey);
      }
      setError(
        (isAxiosError(err) && err.response?.data?.message) ||
          "Couldn't translate this message. Please try again.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  const shown = isTranslated ? translations.get(cacheKey) : undefined;
  return {
    text: shown?.text ?? original,
    translatedFrom: shown && languageName(shown.sourceLanguage),
    canTranslate: isEnabled && canTranslate && !untranslatable.has(cacheKey),
    isLoading,
    error,
    toggle,
  };
}
