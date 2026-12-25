const RECORDING_TYPES = [
  "audio/webm;codecs=opus",
  "audio/ogg;codecs=opus",
  "audio/mp4",
];

export const getRecordingType = () =>
  RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported(type));

/**
 * Turns a recording into the only format WhatsApp shows as a voice note: mono
 * Opus in an Ogg file. Browsers that can't do that send MP4 as ordinary audio.
 */
export async function toVoiceNote(recording: Blob): Promise<File> {
  const {
    BlobSource,
    BufferTarget,
    Conversion,
    Input,
    MP4,
    OGG,
    OggOutputFormat,
    Output,
    WEBM,
  } = await import("mediabunny");
  try {
    const target = new BufferTarget();
    const conversion = await Conversion.init({
      input: new Input({
        source: new BlobSource(recording),
        formats: [WEBM, OGG, MP4],
      }),
      output: new Output({ format: new OggOutputFormat(), target }),
      audio: { codec: "opus", numberOfChannels: 1 },
      showWarnings: false,
    });
    if (!conversion.isValid) throw new Error("Can't convert the recording");
    await conversion.execute();
    return new File([target.buffer!], "voice-note.ogg", { type: "audio/ogg" });
  } catch (err) {
    if (!recording.type.startsWith("audio/mp4")) throw err;
    return new File([recording], "voice-note.m4a", { type: "audio/mp4" });
  }
}
