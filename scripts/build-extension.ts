import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { build } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const distDir = path.join(repoRoot, 'dist');

// ---------------------------------------------------------------------------
// Minimal zero-dependency PNG generator for crisp extension icons
// ---------------------------------------------------------------------------
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function renderSatelliteIconPng(size: number): Buffer {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const radius = size * 0.46;

  for (let y = 0; y < size; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      const px = rowStart + 1 + x * 4;

      if (dist > radius + 0.5) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      // Deep emerald-teal circular badge with crisp white orbital arcs & dot
      const normDist = dist / radius;
      const angle = Math.atan2(dy, dx);
      const isCenterDot = normDist < 0.17;
      const isInnerArc =
        Math.abs(normDist - 0.42) < 0.085 && (Math.abs(angle) < 1.05 || Math.abs(angle) > 2.1);
      const isOuterArc =
        Math.abs(normDist - 0.68) < 0.085 && (Math.abs(angle) < 0.95 || Math.abs(angle) > 2.2);

      const alpha = dist > radius - 0.5 ? Math.max(0, Math.min(255, Math.round((radius + 0.5 - dist) * 255))) : 255;

      if (isCenterDot || isInnerArc || isOuterArc) {
        raw[px] = 255;
        raw[px + 1] = 255;
        raw[px + 2] = 255;
        raw[px + 3] = alpha;
      } else {
        // Subtle vertical gradient from #0d7a4f to #075985
        const t = y / size;
        raw[px] = Math.round(13 * (1 - t) + 7 * t);
        raw[px + 1] = Math.round(122 * (1 - t) + 89 * t);
        raw[px + 2] = Math.round(79 * (1 - t) + 133 * t);
        raw[px + 3] = alpha;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function bundleEntry(
  entryPath: string,
  fileName: string,
  format: 'iife' | 'es',
  globalName?: string,
): Promise<void> {
  await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      target: 'chrome120',
      lib: {
        entry: entryPath,
        formats: [format],
        name: globalName,
        fileName: () => fileName,
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });
}

async function main(): Promise<void> {
  await rm(distDir, { recursive: true, force: true });
  await mkdir(path.join(distDir, 'icons'), { recursive: true });

  console.log('[build] Bundling MAIN-world payload interceptor...');
  await bundleEntry(
    path.join(repoRoot, 'extension/src/content/main-world-interceptor.ts'),
    'main-world-interceptor.js',
    'iife',
    'GFStarlinkInterceptor',
  );

  console.log('[build] Bundling isolated content script...');
  await bundleEntry(
    path.join(repoRoot, 'extension/src/content/index.ts'),
    'content.js',
    'iife',
    'GFStarlinkContent',
  );

  console.log('[build] Bundling background service worker...');
  await bundleEntry(
    path.join(repoRoot, 'extension/src/background/service-worker.ts'),
    'background.js',
    'es',
  );

  console.log('[build] Copying manifest and generating icons...');
  await copyFile(
    path.join(repoRoot, 'extension/manifest.json'),
    path.join(distDir, 'manifest.json'),
  );

  for (const size of [16, 32, 48, 128]) {
    const png = renderSatelliteIconPng(size);
    await writeFile(path.join(distDir, 'icons', `icon-${size}.png`), png);
  }

  console.log(`[build] Chrome Extension built successfully in ${distDir}`);
}

main().catch((err) => {
  console.error('[build] Failed:', err);
  process.exit(1);
});
