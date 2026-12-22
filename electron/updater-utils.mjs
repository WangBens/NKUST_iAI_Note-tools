import { timingSafeEqual } from "node:crypto";

export const GITHUB_REPO_OWNER = "WangBens";
export const GITHUB_REPO_NAME = "NKUST_iAI_Note-tools";
export const GITHUB_LATEST_RELEASE_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`;

const TRUSTED_DOWNLOAD_HOSTS = new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);

/**
 * Verify a download URL uses HTTPS and points to an official GitHub release host.
 */
export function isTrustedReleaseUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl ?? ""));
    return (
      parsed.protocol === "https:" &&
      TRUSTED_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

/**
 * Parse a SemVer string like "v1.2.0" or "1.2.0-beta.1" into [major, minor, patch].
 */
export function parseSemver(version) {
  const cleaned = String(version ?? "")
    .trim()
    .replace(/^v/i, "")
    .split(/[-+]/)[0];
  const parts = cleaned.split(".").map((n) => {
    const parsed = Number.parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

/**
 * Return 1 if `a > b`, -1 if `a < b`, 0 if equal.
 */
export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

/**
 * Extract a 64-char lowercase SHA-256 hex digest from a GitHub Release asset's `digest` field
 * (e.g. "sha256:abcdef..."). Returns null if missing or malformed.
 */
export function extractSha256Digest(asset) {
  const raw = typeof asset?.digest === "string" ? asset.digest.trim() : "";
  const match = raw.match(/^sha256:([a-f0-9]{64})$/i);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Find a SHA256SUMS.txt manifest asset in a GitHub Release's asset list.
 */
export function findChecksumsAsset(assets) {
  if (!Array.isArray(assets)) return null;
  return (
    assets.find(
      (a) =>
        a &&
        typeof a.name === "string" &&
        /^sha256sums(?:\.txt)?$/i.test(a.name.trim()) &&
        isTrustedReleaseUrl(a.browser_download_url),
    ) ?? null
  );
}

/**
 * Parse standard `sha256sum` output and return the 64-char lowercase hex digest
 * matching `assetName`, or null if not found.
 */
export function parseSha256Sums(content, assetName) {
  if (!content || !assetName) return null;
  const target = String(assetName).trim();
  for (const rawLine of String(content).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (!match) continue;
    const [, hash, file] = match;
    const normalizedFile = file.trim().replace(/^\.\//, "");
    if (normalizedFile === target) {
      return hash.toLowerCase();
    }
  }
  return null;
}

/**
 * Constant-time SHA-256 hex string comparison.
 */
export function verifySha256Hex(actualHex, expectedHex) {
  const a = String(actualHex ?? "").trim().toLowerCase();
  const b = String(expectedHex ?? "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(a) || !/^[a-f0-9]{64}$/.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/**
 * Pick the best installer asset from a GitHub Release's `assets` list
 * for the given `platform` (`win32` | `darwin` | `linux`) and `arch` (`x64` | `arm64`).
 */
export function pickReleaseAsset(
  assets,
  platform = process.platform,
  arch = process.arch,
) {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const valid = assets.filter(
    (a) =>
      a &&
      typeof a.name === "string" &&
      isTrustedReleaseUrl(a.browser_download_url),
  );
  if (!valid.length) return null;

  const find = (re) => valid.find((a) => re.test(a.name)) ?? null;

  if (platform === "win32") {
    return (
      find(/setup.*\.exe$/i) ||
      find(/\.exe$/i) ||
      find(/win.*\.zip$/i)
    );
  }

  if (platform === "darwin") {
    if (arch === "arm64") {
      return (
        find(/arm64.*\.dmg$/i) ||
        find(/\.dmg$/i) ||
        find(/arm64.*\.zip$/i) ||
        find(/mac.*\.zip$/i)
      );
    }
    return (
      find(/(?:x64|intel).*\.dmg$/i) ||
      find(/^(?!.*arm64).*\.dmg$/i) ||
      find(/\.dmg$/i) ||
      find(/^(?!.*arm64).*mac.*\.zip$/i)
    );
  }

  // Linux
  return find(/\.AppImage$/i) || find(/\.deb$/i);
}
