// Vercel Function entry point (Node.js runtime).
//
// Vercel turns every file in the root `api/` directory into a function. This
// one serves the whole Express API: vercel.json rewrites `/api/*` and `/test`
// here, and Express still sees the original request path, so the routes in
// backend/app.ts match exactly as they do locally.
//
// The app connects to MongoDB lazily (see backend/configuration/db.ts) and
// never calls `listen`.
import app from "../backend/app";

export default app;
