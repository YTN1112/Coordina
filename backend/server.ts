// Local development / traditional hosting entry point.
// On Vercel this file is not used: api/index.ts re-exports the app instead.
import app from "./app";
import connectDB from "./configuration/db";

const PORT = process.env.PORT || 5001;

connectDB()
  .then(() => {
    app.listen(PORT, () =>
      console.log(`Coordina server running on http://localhost:${PORT}`)
    );
  })
  .catch((error) => {
    // Exiting is fine for a long-running local server; the serverless entry
    // (api/index.ts) never imports this file.
    console.error(`MongoDB Connection Error: ${(error as Error).message}`);
    process.exit(1);
  });
