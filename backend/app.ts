import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import morgan from "morgan";
import session from "express-session";
import { ensureDbConnection } from "./configuration/db";

import userRoutes from "./routes/userRoute";
import eventRoutes from "./routes/eventRoute";
import eventtimeRoute from "./routes/eventtimeRoute";
import authRoutes from "./routes/auth";

// Builds and exports the Express app WITHOUT listening on a port.
// - Local development: server.ts imports it, connects to MongoDB and listens.
// - Vercel: api/index.ts re-exports it as a Vercel Function.

dotenv.config();
const app = express();

const isProduction =
  process.env.NODE_ENV === "production" || process.env.VERCEL === "1";

// Behind Vercel's (or any) reverse proxy: trust X-Forwarded-Proto so that
// `secure` session cookies are issued over HTTPS.
app.set("trust proxy", 1);

// CORS: comma-separated list of allowed origins. In production the Angular app
// is served from the same origin as the API, so this mainly matters locally
// (Angular dev server on http://localhost:4200 calling http://localhost:5001).
const allowedOrigins = (process.env.CORS_ORIGINS || "http://localhost:4200")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin: allowedOrigins,
  credentials: true
}));

// Session (must come AFTER CORS)
// NOTE: the default in-memory store is not shared between serverless instances
// and is lost on cold starts; replace it with a persistent store later.
app.use(session({
  secret: process.env.SESSION_SECRET || 'defaultsecret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: isProduction, // HTTPS only in production
    httpOnly: true,
    sameSite: "lax", // frontend and API are same-origin in production
    maxAge: 24 * 60 * 60 * 1000
  }
}));

// Middleware
app.use(express.json());
app.use(morgan("dev"));

// Database connection: wait for the cached connection before any route that
// may query MongoDB. Unknown routes still get a fast JSON 404 below.
app.use(["/api/users", "/api/events", "/api/eventtimes", "/auth"], ensureDbConnection);

// Routes
app.use("/api/users", userRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/eventtimes", eventtimeRoute);
app.use("/auth", authRoutes);

app.get("/test", (req, res) => {
  res.status(200).send("It works!");
});

// Root route
app.get("/", (req, res) => {
  res.send({
    message: "Welcome to Coordina API",
    endpoints: {
      users: "/api/users",
      events: "/api/events",
      eventtime: "/api/eventtimes",
    },
  });
});

// 404 Handler
app.use((req, res, next) => {
  res.status(404).json({ error: "Route not found" });
});

// Global Error Handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error("Error:", err?.stack ?? err);
  res.status(500).json({ error: err?.message || "Server Error" });
});

export default app;
