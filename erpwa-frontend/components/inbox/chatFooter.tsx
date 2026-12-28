"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import dynamic from "next/dynamic";
import { motion } from "framer-motion";
import { Smile, Paperclip, Mic, Send } from "lucide-react";
import type { Message, Conversation } from "@/lib/types";
import WhatsAppText, { hasFormatting } from "@/components/whatsappText";
import { getReplyPreview } from "@/lib/replyPreview";
import { handleFormatShortcut, insertText } from "@/lib/whatsappFormat";
import { getPastedFiles } from "@/lib/pastedFiles";
import { htmlToWhatsApp } from "@/lib/pastedText";
import VoiceRecorder from "./voiceRecorder";

const EmojiPanel = dynamic(() => import("./emojiPanel"), { ssr: false });

interface Props {
  conversation: Conversation;
  inputValue: string;
  setInputValue: (v: string) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  replyTo: Message | null;
  onCancelReply: () => void;
  onSend: () => void;
  onSendVoice: (file: File) => Promise<void>;
  onPasteFiles: (files: File[]) => void;
  onToggleAttach: () => void;
  onSendTemplate: () => void;
  isSessionActive: boolean;
}

export default function ChatFooter({
  conversation,
  inputValue,
  setInputValue,
  inputRef,
  replyTo,
  onCancelReply,
  onSend,
  onSendVoice,
  onPasteFiles,
  onToggleAttach,
  onSendTemplate,
  isSessionActive,
}: Props) {
  const [isEmojiOpen, setIsEmojiOpen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const closeEmoji = useCallback(() => setIsEmojiOpen(false), []);
  const stopRecording = useCallback(() => setIsRecording(false), []);

  // The box grows with its text, up to its largest height
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, [inputValue, inputRef, isRecording]);

  // Files can be pasted without clicking the box first, as in WhatsApp
  const canPaste = isSessionActive && !isRecording && !conversation.isBlocked;
  useEffect(() => {
    if (!canPaste) return;
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement;
      const isOtherField =
        target !== inputRef.current && target.closest("input, textarea, [contenteditable]");
      if (isOtherField) return;
      const files = getPastedFiles(e.clipboardData);
      if (files.length) {
        e.preventDefault();
        setIsEmojiOpen(false);
        onPasteFiles(files);
        return;
      }

      const html = e.clipboardData?.getData("text/html");
      if (target !== inputRef.current || !html) return;
      const text = htmlToWhatsApp(html, e.clipboardData!.getData("text/plain"));
      if (!text) return;
      e.preventDefault();
      insertText(inputRef.current, text);
    };
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [canPaste, inputRef, onPasteFiles]);

  const startRecording = () => {
    setIsEmojiOpen(false);
    setIsRecording(true);
  };

  const send = () => {
    setIsEmojiOpen(false);
    onSend();
  };

  const insertEmoji = (emoji: string) => {
    const input = inputRef.current;
    const start = input?.selectionStart ?? inputValue.length;
    const end = input?.selectionEnd ?? start;
    // Update the box now, so the cursor can be put after the emoji
    flushSync(() =>
      setInputValue(inputValue.slice(0, start) + emoji + inputValue.slice(end)),
    );
    // On phones, focusing the box would open the keyboard over the emoji
    if (window.matchMedia("(pointer: fine)").matches) input?.focus();
    input?.setSelectionRange(start + emoji.length, start + emoji.length);
  };

  if (conversation.isBlocked) {
    return (
      <div className="relative z-10 flex-shrink-0 bg-muted/30 border-t border-border px-4 py-4 text-center text-xs sm:text-sm text-muted-foreground font-medium flex items-center justify-center gap-2 select-none">
        <span>This contact is blocked. Unblock them to resume conversation.</span>
      </div>
    );
  }

  return (
    <div
      data-typing-bar
      className="relative z-10 flex-shrink-0 bg-card border-t border-border"
    >
      {isEmojiOpen && isSessionActive && (
        <EmojiPanel onSelect={insertEmoji} onClose={closeEmoji} />
      )}

      {/* REPLY PREVIEW */}
      {replyTo && (
        <div className="px-4 py-2 bg-muted/50 border-l-4 border-primary flex items-center justify-between">
          <div className="text-xs min-w-0">
            <div className="font-medium">
              {replyTo.sender === "executive"
                ? "You"
                : conversation.companyName}
            </div>
            <div className="truncate max-w-xs text-muted-foreground">
              <WhatsAppText text={getReplyPreview(replyTo).text} singleLine />
            </div>
          </div>

          <button
            onClick={onCancelReply}
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            ✕
          </button>
        </div>
      )}

      {/* The box can only show WhatsApp's symbols, so show the result too */}
      {isSessionActive && !isRecording && hasFormatting(inputValue) && (
        <div className="px-4 pt-2.5">
          <p className="mb-1 text-xs text-muted-foreground">Preview</p>
          <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-muted/30 px-3 py-2 text-sm">
            <WhatsAppText text={inputValue} />
          </div>
        </div>
      )}

      {/* INPUT ROW */}
      <div className="px-3 sm:px-4 py-2.5 sm:py-3">
        {isRecording ? (
          <VoiceRecorder onSend={onSendVoice} onClose={stopRecording} />
        ) : (
          <div className="flex items-end gap-2">
            {/* LEFT ICONS */}
            <div className="flex items-center gap-0.5 sm:gap-1">
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => setIsEmojiOpen((open) => !open)}
                disabled={!isSessionActive}
                aria-label="Emoji"
                aria-expanded={isEmojiOpen}
                title="Emoji"
                className="p-1.5 sm:p-2 rounded-full hover:bg-muted disabled:opacity-40"
              >
                <Smile className="w-4 h-4 sm:w-5 sm:h-5 text-muted-foreground" />
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => {
                  setIsEmojiOpen(false);
                  onToggleAttach();
                }}
                disabled={!isSessionActive}
                aria-label="Attach"
                title="Attach"
                className="p-1.5 sm:p-2 rounded-full hover:bg-muted disabled:opacity-40"
              >
                <Paperclip className="w-4 h-4 sm:w-5 sm:h-5 text-muted-foreground" />
              </motion.button>
            </div>

            {/* TEXT INPUT */}
            <div className="flex-1 bg-muted/50 rounded-lg px-3 sm:px-4 py-2 sm:py-2.5">
              <textarea
                ref={inputRef}
                rows={1}
                disabled={!isSessionActive}
                placeholder={
                  isSessionActive ? "Type a message" : "Template message required"
                }
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  handleFormatShortcut(e);
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing &&
                    isSessionActive
                  ) {
                    e.preventDefault();
                    send();
                  }
                }}
                className="block max-h-36 w-full resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>

            {/* RIGHT ACTION */}
            {!isSessionActive ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={onSendTemplate}
                className="bg-primary text-primary-foreground px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg font-medium text-xs sm:text-sm whitespace-nowrap"
              >
                <span className="hidden sm:inline">Send Template</span>
                <span className="sm:hidden">Template</span>
              </motion.button>
            ) : inputValue.trim() ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={send}
                aria-label="Send"
                className="bg-primary text-primary-foreground p-2 sm:p-2.5 rounded-full"
              >
                <Send className="w-4 h-4 sm:w-5 sm:h-5" />
              </motion.button>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={startRecording}
                aria-label="Record a voice note"
                title="Record a voice note"
                className="p-1.5 sm:p-2 rounded-full hover:bg-muted"
              >
                <Mic className="w-4 h-4 sm:w-5 sm:h-5 text-muted-foreground" />
              </motion.button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
