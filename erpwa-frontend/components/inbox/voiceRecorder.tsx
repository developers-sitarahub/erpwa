"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Send, Trash2 } from "lucide-react";
import { toast } from "react-toastify";
import { getErrorMessage } from "@/lib/errorMessage";
import { getRecordingType, toVoiceNote } from "@/lib/voiceNote";

function getMicError(err: unknown) {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError") {
    return "Allow the microphone for this site in your browser, then try again.";
  }
  if (name === "NotFoundError") return "No microphone found.";
  return "Couldn't start recording. Please try again.";
}

/** Records from the moment it is shown. Closing it discards the recording. */
export default function VoiceRecorder({
  onSend,
  onClose,
}: {
  onSend: (file: File) => Promise<void>;
  onClose: () => void;
}) {
  const [recorder, setRecorder] = useState<MediaRecorder | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [isStopped, setIsStopped] = useState(false);
  const chunks = useRef<Blob[]>([]);

  useEffect(() => {
    let isCancelled = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        });
        if (isCancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const active = new MediaRecorder(stream, { mimeType: getRecordingType() });
        chunks.current = [];
        active.ondataavailable = (e) => {
          if (e.data.size) chunks.current.push(e.data);
        };
        active.start();
        const startedAt = Date.now();
        timer = setInterval(() => {
          if (active.state === "recording") {
            setSeconds(Math.floor((Date.now() - startedAt) / 1000));
          }
        }, 250);
        setRecorder(active);
      } catch (err) {
        if (isCancelled) return;
        toast.error(getMicError(err));
        onClose();
      }
    };
    start();

    return () => {
      isCancelled = true;
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [onClose]);

  const send = async () => {
    if (!recorder || isSending) return;
    setIsSending(true);
    try {
      if (recorder.state !== "inactive") {
        await new Promise((resolve) => {
          recorder.addEventListener("stop", resolve, { once: true });
          recorder.stop();
        });
        recorder.stream.getTracks().forEach((track) => track.stop());
        setIsStopped(true);
      }
      const recording = new Blob(chunks.current, { type: recorder.mimeType });
      await onSend(await toVoiceNote(recording));
      onClose();
    } catch (err) {
      // The recording is kept, so sending can be tried again
      console.error("Failed to send voice note", err);
      toast.error(getErrorMessage(err, "Couldn't send the voice note. Please try again."));
      setIsSending(false);
    }
  };

  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <div className="flex items-center justify-end gap-3">
      <button
        type="button"
        onClick={onClose}
        disabled={isSending}
        aria-label="Delete recording"
        title="Delete"
        className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-destructive disabled:opacity-40"
      >
        <Trash2 className="h-5 w-5" />
      </button>
      <div className="flex items-center gap-2 rounded-full bg-muted/50 px-4 py-2 text-sm">
        <span
          className={`h-2.5 w-2.5 rounded-full bg-red-500 ${
            recorder && !isStopped ? "animate-pulse motion-reduce:animate-none" : "opacity-40"
          }`}
        />
        <span className="tabular-nums">{time}</span>
        <span role="status" className="text-muted-foreground">
          {isSending ? "Sending" : isStopped ? "Not sent" : recorder ? "Recording" : "Starting"}
        </span>
      </div>
      <button
        type="button"
        onClick={send}
        disabled={!recorder || isSending}
        aria-label="Send voice note"
        title="Send"
        className="rounded-full bg-primary p-2.5 text-primary-foreground disabled:opacity-50"
      >
        {isSending ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <Send className="h-5 w-5" />
        )}
      </button>
    </div>
  );
}
