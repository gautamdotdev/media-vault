import rateLimit from "express-rate-limit";

const jsonMessage = (message) => ({ success: false, message });

export const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: jsonMessage("Too many requests. Please try again later."),
});

export const accessLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: jsonMessage("Too many unlock attempts. Please try again in 15 minutes."),
});

export const sensitiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: jsonMessage("Too many requests. Please slow down."),
});
