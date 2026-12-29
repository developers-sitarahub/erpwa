import rateLimit from "express-rate-limit";

/**
 * Password reset limiter
 * - 5 attempts per 15 minutes per IP
 */
export const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many attempts. Please try again later.",
  },
});

/** Translations cost money, so limit each user. Use after authenticate. */
export const translateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: (req) => String(req.user.id),
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many translations. Please wait a minute." },
});

/** Each preview opens a web page, so limit each user. Use after authenticate. */
export const linkPreviewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  keyGenerator: (req) => String(req.user.id),
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many link previews. Please wait a minute." },
});
