// Absolute backend origin for SERVER-SIDE fetches (generateMetadata, route
// handlers). `API_BASE` in ./api is a browser-relative path ("/api/backend")
// and throws "Failed to parse URL" when used from the server.
//
// Keep the default in sync with `BACKEND_URL` in next.config.mjs.
export const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:4001";
