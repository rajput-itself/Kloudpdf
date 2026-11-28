import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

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
  plugins: [react(), hostingerParityPreviewPlugin()],
  base: '/',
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
