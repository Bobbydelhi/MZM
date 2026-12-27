import dns from "node:dns/promises";

/**
 * True only when DNS itself says the host does not exist (NXDOMAIN). A failed system lookup is not
 * enough: it also covers domains with no address and networks where nothing resolves, such as a
 * sandbox behind a proxy. So the resolver must also know the top-level domain. Any other answer,
 * timeout or refusal returns false.
 */
export async function isDomainMissing(hostname: string): Promise<boolean> {
  const host = hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  const tld = host.split(".").pop() ?? "";
  if (!host.includes(".") || !/[a-z]/.test(tld)) return false;
  const resolver = new dns.Resolver({ timeout: 2_000, tries: 2 });
  try {
    await resolver.resolve4(host);
    return false;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOTFOUND") return false;
  }
  try {
    return (await resolver.resolveNs(tld)).length > 0;
  } catch {
    return false;
  }
}
