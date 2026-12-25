import { useCallback, useState } from "react";

const drafts = new Map<string, string>();

/** The unsent text of a chat. It is kept while the user looks at other chats. */
export function useDraft(conversationId: string) {
  const [draft, setState] = useState(() => drafts.get(conversationId) || "");

  const setDraft = useCallback(
    (text: string) => {
      drafts.set(conversationId, text);
      setState(text);
    },
    [conversationId],
  );

  /** Puts back text that couldn't be sent, before anything typed since. */
  const restoreDraft = useCallback(
    (text: string) =>
      setDraft([text, drafts.get(conversationId)].filter(Boolean).join(" ")),
    [conversationId, setDraft],
  );

  return { draft, setDraft, restoreDraft };
}
