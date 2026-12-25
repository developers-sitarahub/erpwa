import {
  TranslateClient,
  TranslateTextCommand,
} from "@aws-sdk/client-translate";

const client = new TranslateClient({
  region: process.env.AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

const ERRORS = {
  TextSizeLimitExceededException: [422, "This message is too long to translate."],
  UnsupportedLanguagePairException: [422, "This language can't be translated yet."],
  AccessDeniedException: [503, "Translation isn't set up yet."],
};

const send = (text, source, target) =>
  client.send(
    new TranslateTextCommand({
      Text: text,
      SourceLanguageCode: source,
      TargetLanguageCode: target,
    }),
  );

/**
 * Translates text whose language isn't known. Needs translate:TranslateText and
 * comprehend:DetectDominantLanguage on the AWS key.
 */
export async function translateText(text, target = "en") {
  try {
    const result = await send(text, "auto", target).catch((err) => {
      // AWS names its best guess when it isn't sure, so use that
      if (
        err.name === "DetectedLanguageLowConfidenceException" &&
        err.DetectedLanguageCode
      ) {
        return send(text, err.DetectedLanguageCode, target);
      }
      throw err;
    });
    // AWS returns the same text when it mistakes the language, as with Swahili
    if (result.TranslatedText.trim() === text.trim()) {
      throw Object.assign(new Error("Text came back unchanged"), {
        name: "UnsupportedLanguagePairException",
      });
    }
    return {
      text: result.TranslatedText,
      sourceLanguage: result.SourceLanguageCode,
    };
  } catch (err) {
    console.error("Translation failed:", err.name, err.message);
    const [status, message] = ERRORS[err.name] || [
      502,
      "Couldn't translate this message. Please try again.",
    ];
    throw Object.assign(new Error(message), { status });
  }
}
