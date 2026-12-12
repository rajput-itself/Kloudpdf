import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function resolveBuildVersionInfo() {
  let pkgVersion = '1.0.0';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
    if (pkg && typeof pkg.version === 'string') pkgVersion = pkg.version;
  } catch {
    // fallback
  }
  let commitSha = process.env.GITHUB_SHA ? process.env.GITHUB_SHA.slice(0, 8) : '';
  if (!commitSha) {
    try {
      commitSha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
    } catch {
      commitSha = 'local';
    }
  }
  const now = new Date();
  const buildId = `${pkgVersion}-${commitSha}-${now.getTime().toString(36)}`;
  return {
    version: pkgVersion,
    commitSha,
    buildId,
    buildTimestamp: now.toISOString(),
  };
}

const BUILD_VERSION_INFO = resolveBuildVersionInfo();

function kloudpdfVersioningPlugin(): Plugin {
  return {
    name: 'kloudpdf-build-versioning',
    closeBundle() {
      const distDir = path.resolve(process.cwd(), 'dist');
      if (!fs.existsSync(distDir)) return;

      fs.writeFileSync(
        path.join(distDir, 'version.json'),
        JSON.stringify(BUILD_VERSION_INFO, null, 2) + '\n',
        'utf8'
      );

      const swPath = path.join(distDir, 'sw.js');
      if (fs.existsSync(swPath)) {
        const raw = fs.readFileSync(swPath, 'utf8');
        const patched = raw
          .replace(/__KLOUDPDF_BUILD_ID__/g, BUILD_VERSION_INFO.buildId)
          .replace('kloudpdf-shell-v6', `kloudpdf-shell-${BUILD_VERSION_INFO.buildId}`);
        fs.writeFileSync(swPath, patched, 'utf8');
      }
    },
  };
}

const LEGACY_ALIASES: Record<string, string> = {
  edit: 'edit-pdf',
  ocr: 'ocr-pdf',
  redact: 'redact-pdf',
  compress: 'compress-pdf',
  batch: 'batch-pdf',
};

function hostingerParityPreviewPlugin(): Plugin {
  return {
    name: 'kloudpdf-hostinger-preview-parity',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) {
          return next();
        }
        const urlObj = new URL(req.url, 'http://127.0.0.1');
        const pathname = urlObj.pathname;

        // Pass through static files with extensions (/assets/*, /sw.js, /sitemap.xml, etc.)
        if (/\.[a-z0-9]+$/i.test(pathname) && pathname !== '/index.html') {
          return next();
        }

        const distDir = path.resolve(process.cwd(), 'dist');

        if (pathname === '/index.html') {
          res.statusCode = 301;
          res.setHeader('Location', '/');
          return res.end();
        }

        if (pathname === '/') {
          const homeFile = path.join(distDir, 'index.html');
          if (fs.existsSync(homeFile)) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.end(fs.readFileSync(homeFile));
          }
          return next();
        }

        const cleanSlug = pathname.replace(/^\/|\/$/g, '');
        const aliasTarget = LEGACY_ALIASES[cleanSlug];
        if (aliasTarget) {
          res.statusCode = 301;
          res.setHeader('Location', `/${aliasTarget}/`);
          return res.end();
        }

        const candidateFile = path.join(distDir, cleanSlug, 'index.html');
        if (fs.existsSync(candidateFile)) {
          if (!pathname.endsWith('/')) {
            res.statusCode = 301;
            res.setHeader('Location', `/${cleanSlug}/`);
            return res.end();
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          return res.end(fs.readFileSync(candidateFile));
        }

        const notFoundFile = path.join(distDir, '404.html');
        if (fs.existsSync(notFoundFile)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          return res.end(fs.readFileSync(notFoundFile));
        }

        res.statusCode = 404;
        return res.end('404 Not Found');
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), hostingerParityPreviewPlugin(), kloudpdfVersioningPlugin()],
  define: {
    __APP_VERSION_INFO__: JSON.stringify(BUILD_VERSION_INFO),
  },
  base: '/',
  worker: {
    format: 'es',
  },
  build: {
    target: 'esnext',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          'pdf-engine': ['pdf-lib', '@pdfsmaller/pdf-encrypt'],
          'pdf-viewer': ['pdfjs-dist'],
          'react-vendor': ['react', 'react-dom'],
          'lucide-icons': ['lucide-react'],
          'ocr-engine': ['tesseract.js'],
          'office-word': ['docx', 'docx-preview'],
          'office-excel': ['xlsx'],
          'office-exceljs': ['exceljs'],
          'office-pptx': ['pptxgenjs'],
          'dom-capture': ['html2canvas', 'dompurify'],
        },
      },
    },
  },
  optimizeDeps: {
    include: ['pdf-lib', 'pdfjs-dist'],
  },
});
