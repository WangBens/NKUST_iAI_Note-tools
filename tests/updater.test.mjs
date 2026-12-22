import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  compareSemver,
  extractSha256Digest,
  findChecksumsAsset,
  isTrustedReleaseUrl,
  parseSemver,
  parseSha256Sums,
  pickReleaseAsset,
  verifySha256Hex,
} from '../electron/updater-utils.mjs';

test('parseSemver and compareSemver handle v-prefixed and plain semantic versions', () => {
  assert.deepEqual(parseSemver('v1.2.0'), [1, 2, 0]);
  assert.deepEqual(parseSemver('1.10.3-beta.1'), [1, 10, 3]);
  assert.equal(compareSemver('v1.2.0', '1.1.0'), 1);
  assert.equal(compareSemver('v1.1.0', '1.1.0'), 0);
  assert.equal(compareSemver('v1.0.9', '1.1.0'), -1);
  assert.equal(compareSemver('v2.0.0', '1.99.99'), 1);
});

test('pickReleaseAsset selects the right installer for Windows, macOS (arm64/x64), and Linux and rejects untrusted URLs', () => {
  const assets = [
    {
      name: 'NKUST iAI Note Tools-1.2.0-win.zip',
      browser_download_url: 'https://github.com/WangBens/NKUST_iAI_Note-tools/releases/download/v1.2.0/win.zip',
    },
    {
      name: 'NKUST iAI Note Tools Setup 1.2.0.exe',
      browser_download_url: 'https://github.com/WangBens/NKUST_iAI_Note-tools/releases/download/v1.2.0/setup.exe',
    },
    {
      name: 'NKUST iAI Note Tools-1.2.0-arm64.dmg',
      browser_download_url: 'https://github.com/WangBens/NKUST_iAI_Note-tools/releases/download/v1.2.0/arm64.dmg',
    },
    {
      name: 'NKUST iAI Note Tools-1.2.0.dmg',
      browser_download_url: 'https://github.com/WangBens/NKUST_iAI_Note-tools/releases/download/v1.2.0/x64.dmg',
    },
    {
      name: 'NKUST iAI Note Tools-1.2.0.AppImage',
      browser_download_url: 'https://github.com/WangBens/NKUST_iAI_Note-tools/releases/download/v1.2.0/app.AppImage',
    },
    {
      name: 'nkust-iai-note-tools_1.2.0_amd64.deb',
      browser_download_url: 'https://github.com/WangBens/NKUST_iAI_Note-tools/releases/download/v1.2.0/app.deb',
    },
    {
      name: 'evil Setup 1.2.0.exe',
      browser_download_url: 'https://evil.example.com/setup.exe',
    },
  ];

  assert.equal(
    pickReleaseAsset(assets, 'win32', 'x64')?.name,
    'NKUST iAI Note Tools Setup 1.2.0.exe',
  );
  assert.equal(
    pickReleaseAsset(assets, 'darwin', 'arm64')?.name,
    'NKUST iAI Note Tools-1.2.0-arm64.dmg',
  );
  assert.equal(
    pickReleaseAsset(assets, 'darwin', 'x64')?.name,
    'NKUST iAI Note Tools-1.2.0.dmg',
  );
  assert.equal(
    pickReleaseAsset(assets, 'linux', 'x64')?.name,
    'NKUST iAI Note Tools-1.2.0.AppImage',
  );
  assert.equal(pickReleaseAsset([], 'win32', 'x64'), null);
  assert.equal(isTrustedReleaseUrl('https://github.com/WangBens/repo/releases/download/v1.0.0/app.exe'), true);
  assert.equal(isTrustedReleaseUrl('https://objects.githubusercontent.com/file.exe'), true);
  assert.equal(isTrustedReleaseUrl('http://github.com/insecure.exe'), false);
  assert.equal(isTrustedReleaseUrl('https://evil.example.com/setup.exe'), false);
});

test('SHA-256 digest extraction, SHA256SUMS parsing, and constant-time verification reject tampered downloads', () => {
  const payload = Buffer.from('nkust-release-binary-payload');
  const validHash = createHash('sha256').update(payload).digest('hex');
  const tamperedHash = createHash('sha256').update('tampered').digest('hex');

  assert.equal(
    extractSha256Digest({ digest: `sha256:${validHash.toUpperCase()}` }),
    validHash,
  );
  assert.equal(extractSha256Digest({ digest: 'md5:1234' }), null);
  assert.equal(extractSha256Digest({}), null);

  const sumsAsset = findChecksumsAsset([
    {
      name: 'SHA256SUMS.txt',
      browser_download_url: 'https://github.com/WangBens/NKUST_iAI_Note-tools/releases/download/v1.3.0/SHA256SUMS.txt',
    },
  ]);
  assert.equal(sumsAsset?.name, 'SHA256SUMS.txt');

  const manifest = [
    `${validHash}  NKUST iAI Note Tools Setup 1.3.0.exe`,
    `${tamperedHash} *NKUST-iAI-Note-Tools-1.3.0.AppImage`,
  ].join('\n');
  assert.equal(parseSha256Sums(manifest, 'NKUST iAI Note Tools Setup 1.3.0.exe'), validHash);
  assert.equal(parseSha256Sums(manifest, 'NKUST-iAI-Note-Tools-1.3.0.AppImage'), tamperedHash);
  assert.equal(parseSha256Sums(manifest, 'missing.exe'), null);

  assert.equal(verifySha256Hex(validHash, validHash), true);
  assert.equal(verifySha256Hex(validHash, tamperedHash), false);
  assert.equal(verifySha256Hex('', validHash), false);
  assert.equal(verifySha256Hex('not-hex', validHash), false);
});
