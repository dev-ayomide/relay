import { AppError } from "@/http/errors";

/**
 * Normalise a site the visitor typed ("tempo.so", "https://tempo.so/pricing") and refuse anything
 * that points inside a network: localhost, private and link-local ranges, raw IPs, odd ports.
 * Jina fetches the page, not us, but we still never ask a third party to read internal addresses.
 */
export function publicSiteUrl(raw: string): URL {
  const input = raw.trim();
  if (!input || input.length > 300) throw new AppError("bad_request", "Enter a website address, like tempo.so.");

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    throw new AppError("bad_request", "That doesn't look like a website address.");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") throw new AppError("blocked_url", "Only http and https sites can be read.");
  if (url.username || url.password) throw new AppError("blocked_url", "Addresses with a login in them can't be read.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new AppError("blocked_url", "Only sites on the standard ports can be read.");

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":");
  const internal = host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".");
  if (isIp || internal) throw new AppError("blocked_url", "Use the site's public domain name, not an internal or IP address.");

  url.hash = "";
  return url;
}
