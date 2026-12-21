import { explorerAccountUrl } from "@/lib/stellar-explorer";

// ... existing blockchain page contents ...
// Facilitator G-account links:
//   href={explorerAccountUrl(status.facilitator.address, status.network)}

// Explorer links in this file open in a new tab and carry an accessible
// new-tab indication, matching the landing page's stellar-badge pattern:
//   <a
//     href={explorerAccountUrl(status.facilitator.address, status.network)}
//     target="_blank"
//     rel="noreferrer"
//     aria-label={`${status.facilitator.address} (opens in new tab)`}
//   >
//     {status.facilitator.address}
//   </a>