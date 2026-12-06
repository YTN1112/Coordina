// Local development / traditional hosting entry point.
// On Vercel this file is not used: api/index.ts re-exports the app instead.
import dns from "dns";
import app from "./app";
import connectDB from "./configuration/db";

// Optional: some machines (VPNs, ad blockers, local DNS proxies) give Node a
// resolver that refuses the SRV lookups `mongodb+srv://` needs, failing with
// `querySrv ECONNREFUSED`. DNS_SERVERS=8.8.8.8,1.1.1.1 works around it locally.
if (process.env.DNS_SERVERS) {
  dns.setServers(process.env.DNS_SERVERS.split(",").map((s) => s.trim()).filter(Boolean));
}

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
