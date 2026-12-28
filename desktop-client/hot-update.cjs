'use strict';
// Lightweight verified frontend (HTML/CSS/JS) hot-update manager.
// Keeps 248MB Electron shell + all local 4K/8K project media untouched while
// allowing ~1MB UI bundles to update silently in seconds from wandouwork.cn.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const MAX_BUNDLE_BYTES = 15 * 1024 * 1024; // 15 MB safety ceiling for UI bundle
const REQUIRED_FILES = ['homepage-test.html', 'ai-node-canvas-test.html'];

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

// Pure-Node ZIP extractor (handles Store=0 and Deflate=8) — zero child processes, zero Defender friction.
function extractZipBuffer(zipBuf, destDir) {
  // Locate End of Central Directory (EOCD)
  let eocd = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Invalid ZIP: missing EOCD');
  const totalEntries = zipBuf.readUInt16LE(eocd + 10);
  let cdOffset = zipBuf.readUInt32LE(eocd + 16);
  const resolvedDest = path.resolve(destDir);

  for (let n = 0; n < totalEntries; n++) {
    if (zipBuf.readUInt32LE(cdOffset) !== 0x02014b50) throw new Error('Invalid ZIP: bad CD entry');
    const method = zipBuf.readUInt16LE(cdOffset + 10);
    const compSize = zipBuf.readUInt32LE(cdOffset + 20);
    const nameLen = zipBuf.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuf.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuf.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cdOffset + 42);
    const rawName = zipBuf.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8').replace(/\\/g, '/');
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (!rawName || rawName.endsWith('/')) continue;
    const cleanRel = rawName.replace(/^\/+/, '');
    const outPath = path.resolve(resolvedDest, cleanRel);
    if (!outPath.startsWith(resolvedDest + path.sep)) throw new Error('ZIP path traversal blocked: ' + rawName);

    if (zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) throw new Error('Invalid ZIP: bad local header');
    const lhNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const compData = zipBuf.subarray(dataStart, dataStart + compSize);

    let fileData;
    if (method === 0) fileData = compData;
    else if (method === 8) fileData = zlib.inflateRawSync(compData);
    else throw new Error('Unsupported ZIP compression method: ' + method);

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    // Unlink first in case a hardlinked base file exists at outPath
    try { fs.unlinkSync(outPath); } catch {}
    fs.writeFileSync(outPath, fileData);
  }
}

async function cloneTreeFast(srcDir, dstDir) {
  await fsp.mkdir(dstDir, { recursive: true });
  const entries = await fsp.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      await cloneTreeFast(s, d);
    } else if (entry.isFile()) {
      try {
        await fsp.link(s, d); // Instant zero-byte NTFS hardlink on same drive
      } catch {
        await fsp.copyFile(s, d); // Fallback if userData is on a different drive (e.g. C: vs D:)
      }
    }
  }
}

function createHotUpdater({ userDataDir, bundledAppRoot, shellVersion, portalFetch }) {
  const hotBase = path.join(userDataDir, 'hot-ui');
  const activeMetaPath = path.join(hotBase, 'active.json');
  let activeRoot = bundledAppRoot;
  let activeUiVersion = shellVersion;
  let bootResolved = false;
  let checking = false;

  function readActiveMeta() {
    try {
      const raw = fs.readFileSync(activeMetaPath, 'utf8');
      const meta = JSON.parse(raw);
      if (meta && typeof meta.dir === 'string' && typeof meta.shellVersion === 'string') return meta;
    } catch {}
    return null;
  }

  // Lock the app root once per process launch so staging a new hot-UI bundle
  // in active.json never invalidates IPC trust for already-open tabs mid-session.
  function resolveAppRoot() {
    if (bootResolved) return activeRoot;
    bootResolved = true;
    const meta = readActiveMeta();
    if (meta && meta.shellVersion === shellVersion) {
      const candidate = path.resolve(meta.dir);
      if (candidate.startsWith(path.resolve(hotBase) + path.sep) &&
          REQUIRED_FILES.every(f => fs.existsSync(path.join(candidate, f)))) {
        activeRoot = candidate;
        activeUiVersion = String(meta.uiVersion || shellVersion);
        return activeRoot;
      }
    }
    activeRoot = bundledAppRoot;
    activeUiVersion = shellVersion;
    return bundledAppRoot;
  }

  async function cleanupOldDirs(keepDirs) {
    try {
      const keep = new Set(keepDirs.filter(Boolean).map(d => path.resolve(d).toLowerCase()));
      const items = await fsp.readdir(hotBase, { withFileTypes: true });
      for (const it of items) {
        if (!it.isDirectory()) continue;
        const full = path.resolve(hotBase, it.name);
        if (!keep.has(full.toLowerCase())) {
          await fsp.rm(full, { recursive: true, force: true }).catch(() => {});
        }
      }
    } catch {}
  }

  async function checkAndStage() {
    if (checking || typeof portalFetch !== 'function') return { updated: false };
    checking = true;
    try {
      const res = await portalFetch('/updates/desktop-v3/ui-manifest.json', {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) return { updated: false };
      const manifest = await res.json().catch(() => null);
      if (!manifest || manifest.schemaVersion !== 1) return { updated: false };
      if (manifest.shellVersion !== shellVersion) return { updated: false };
      const nextUi = String(manifest.uiVersion || '').trim();
      const expectedSha = String(manifest.sha256 || '').trim().toLowerCase();
      const bundlePath = String(manifest.bundlePath || '/updates/desktop-v3/ui-bundle.zip');
      if (!nextUi || nextUi === activeUiVersion || !/^[a-f0-9]{64}$/.test(expectedSha)) return { updated: false };
      if (!bundlePath.startsWith('/updates/desktop-v3/')) return { updated: false };

      const curMeta = readActiveMeta();
      if (curMeta && curMeta.shellVersion === shellVersion && curMeta.uiVersion === nextUi && curMeta.sha256 === expectedSha) {
        return { updated: false, alreadyStaged: true, uiVersion: nextUi };
      }

      const bRes = await portalFetch(bundlePath, {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30000)
      });
      if (!bRes.ok) return { updated: false };
      const arrBuf = await bRes.arrayBuffer();
      const zipBuf = Buffer.from(arrBuf);
      if (!zipBuf.length || zipBuf.length > MAX_BUNDLE_BYTES) return { updated: false };
      if (sha256(zipBuf) !== expectedSha) throw new Error('Hot-UI SHA256 mismatch');

      const safeTag = nextUi.replace(/[^a-zA-Z0-9._-]/g, '_');
      const stageDir = path.join(hotBase, `ui-${safeTag}-${Date.now()}`);
      await fsp.mkdir(hotBase, { recursive: true });
      await cloneTreeFast(bundledAppRoot, stageDir);
      extractZipBuffer(zipBuf, stageDir);

      for (const reqFile of REQUIRED_FILES) {
        if (!fs.existsSync(path.join(stageDir, reqFile))) throw new Error('Hot-UI missing ' + reqFile);
      }

      const tmpMeta = activeMetaPath + '.tmp';
      const metaPayload = JSON.stringify({
        shellVersion,
        uiVersion: nextUi,
        sha256: expectedSha,
        dir: stageDir,
        stagedAt: new Date().toISOString()
      }, null, 2);
      await fsp.writeFile(tmpMeta, metaPayload, 'utf8');
      await fsp.rename(tmpMeta, activeMetaPath);

      await cleanupOldDirs([activeRoot, stageDir]);
      return { updated: true, uiVersion: nextUi, notes: String(manifest.notes || '') };
    } catch {
      return { updated: false };
    } finally {
      checking = false;
    }
  }

  return {
    resolveAppRoot,
    checkAndStage,
    cleanupOldDirs: () => cleanupOldDirs([activeRoot, readActiveMeta()?.dir]),
    getInfo: () => ({ shellVersion, uiVersion: activeUiVersion, isHot: activeRoot !== bundledAppRoot })
  };
}

module.exports = { createHotUpdater, extractZipBuffer };
