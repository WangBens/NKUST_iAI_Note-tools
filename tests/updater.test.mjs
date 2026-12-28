import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const TRUSTED_RELEASE_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

function isTrustedReleaseUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl ?? ''));
    return (
      parsed.protocol === 'https:' &&
      TRUSTED_RELEASE_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

function validateTauriUpdaterManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') return false;
  if (
    typeof manifest.version !== 'string' ||
    !/^\d+\.\d+\.\d+/.test(manifest.version)
  ) {
    return false;
  }
  if (!manifest.platforms || typeof manifest.platforms !== 'object')
    return false;
  const entries = Object.entries(manifest.platforms);
  if (entries.length === 0) return false;
  for (const [target, info] of entries) {
    if (
      !/^(?:windows-x86_64|darwin-aarch64|darwin-x86_64|linux-x86_64)$/.test(
        target,
      )
    ) {
      return false;
    }
    if (!info || typeof info !== 'object') return false;
    if (
      typeof info.signature !== 'string' ||
      info.signature.trim().length < 20
    ) {
      return false;
    }
    if (!isTrustedReleaseUrl(info.url)) return false;
  }
  return true;
}

test('Tauri v2 updater configuration in tauri.conf.json has a valid pubkey, official endpoint, and strict CSP', () => {
  const conf = JSON.parse(
    readFileSync(join(process.cwd(), 'src-tauri', 'tauri.conf.json'), 'utf8'),
  );
  const updater = conf.plugins?.updater;
  assert.ok(updater, 'plugins.updater must exist');
  assert.ok(
    typeof updater.pubkey === 'string' && updater.pubkey.trim().length > 40,
    'Tauri updater pubkey must be configured',
  );
  assert.ok(
    Array.isArray(updater.endpoints) &&
      updater.endpoints.some(
        (u) =>
          isTrustedReleaseUrl(u) &&
          u.endsWith('/releases/latest/download/latest.json'),
      ),
    'Tauri updater endpoint must point to official GitHub Releases latest.json over HTTPS',
  );
  assert.ok(
    typeof conf.app?.security?.csp === 'string' &&
      conf.app.security.csp.includes("script-src 'self'") &&
      conf.app.security.csp.includes("connect-src 'self' blob:"),
    'Tauri CSP must be explicitly configured (never null) and allow blob: in connect-src',
  );
});

test('Tauri v2 latest.json manifest validator accepts signed official releases and rejects tampered/untrusted URLs', () => {
  const validManifest = {
    version: '2.0.1',
    notes: 'Release v2.0.1',
    pub_date: '2026-12-25T15:00:00.000Z',
    platforms: {
      'windows-x86_64': {
        signature: 'dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmb3Igd2luZG93cw==',
        url: 'https://github.com/WangBens/NKUST_iAI_Note-tools/releases/download/v2.0.1/NKUST.iAI.Note.Tools_2.0.1_x64-setup.exe',
      },
      'darwin-aarch64': {
        signature: 'dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmb3IgbWFjb3M=',
        url: 'https://github.com/WangBens/NKUST_iAI_Note-tools/releases/download/v2.0.1/NKUST.iAI.Note.Tools.app.tar.gz',
      },
      'linux-x86_64': {
        signature: 'dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmb3IgbGludXg=',
        url: 'https://github.com/WangBens/NKUST_iAI_Note-tools/releases/download/v2.0.1/NKUST.iAI.Note.Tools_2.0.1_amd64.AppImage',
      },
    },
  };
  assert.equal(validateTauriUpdaterManifest(validManifest), true);

  // Reject missing signature
  const missingSig = structuredClone(validManifest);
  missingSig.platforms['windows-x86_64'].signature = '';
  assert.equal(validateTauriUpdaterManifest(missingSig), false);

  // Reject untrusted HTTP or third-party host
  const evilHost = structuredClone(validManifest);
  evilHost.platforms['linux-x86_64'].url =
    'https://evil.example.com/app.AppImage';
  assert.equal(validateTauriUpdaterManifest(evilHost), false);

  const insecureHttp = structuredClone(validManifest);
  insecureHttp.platforms['windows-x86_64'].url =
    'http://github.com/WangBens/NKUST_iAI_Note-tools/releases/download/v2.0.1/setup.exe';
  assert.equal(validateTauriUpdaterManifest(insecureHttp), false);
});

test('project manifests share synchronized version and release workflow guards workflow_dispatch publishing', () => {
  const pkg = JSON.parse(
    readFileSync(join(process.cwd(), 'package.json'), 'utf8'),
  );
  const tauriConf = JSON.parse(
    readFileSync(join(process.cwd(), 'src-tauri', 'tauri.conf.json'), 'utf8'),
  );
  const cargoToml = readFileSync(
    join(process.cwd(), 'src-tauri', 'Cargo.toml'),
    'utf8',
  );
  const cargoVer = cargoToml.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  assert.equal(pkg.version, '2.0.1');
  assert.equal(tauriConf.version, pkg.version);
  assert.equal(cargoVer, pkg.version);

  const workflow = readFileSync(
    join(process.cwd(), '.github', 'workflows', 'release-desktop.yml'),
    'utf8',
  );
  assert.doesNotMatch(workflow, /default:\s*"v2\.0\.0"/);
  assert.match(workflow, /publish_release:/);
  assert.match(workflow, /default:\s*false/);
  assert.match(
    workflow,
    /if:\s*startsWith\(github\.ref,\s*'refs\/tags\/v'\)\s*\|\|\s*\(github\.event_name == 'workflow_dispatch' && inputs\.publish_release == true\)/,
  );
  assert.match(workflow, /hashFiles\('scripts\/build-ffmpeg-audio-only\.sh'\)/);
  assert.match(workflow, /if-no-files-found:\s*error/);
});
