import {rateLimit} from "express-rate-limit";

const shouldSkip = (req) => 
    req.method === "OPTIONS" ||
    (process.env.NODE_ENV !== "production" && 
        process.env.DISABLE_RATE_LIMIT === "true"
    );

const createLimiter = ({windowMs, limit, message}) =>
    rateLimit({
        windowMs,
        limit,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        skip: shouldSkip,
        handler: (req, res, _next, options) => {
            console.warn(`[rate-limit] 429 ip=${req.ip} method=${req.method} path=${req.originalUrl}`,);

            return res.status(options.statusCode).json({
                error: "too_many_requests",
                message,
            });
        },
    });

export const globalApiLimiter = createLimiter({
    windowMs: 60 * 1000,
    limit: 200,
    message: "Too many requests, Please slow down and try again shortly",
});

export const loginLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 25,
    message: "Too many login attempts. Please try again in 15 minutes",
});

export const registerLimiter = createLimiter({
    windowMs: 50 * 50 * 1000,
    limit: 15,
    message: "Too many accounts created from this network. Try again later",
});

export const codeExecuteLimiter = createLimiter({
    windowMs: 5 * 60 * 1000,
    limit: 25, 
    message: "Code execution rate limit reached. Please wait a few minutes before running again",
});

export const meetingCreateLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: "Too many meetings created. Please wait before creating another",
});
