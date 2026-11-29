#!/usr/bin/env node
/**
 * A local synthetic "Fascicolo" to try Smart Import in your own Chrome.
 *
 *   pnpm dev:portal        → https://fse-test.localhost:4319/documenti
 *
 * - The page is tests/synthetic-fixtures/fse/document-list.html (invented data).
 * - Each "Scarica PDF" returns a small valid PDF with invented content.
 * - HTTPS with a self-signed certificate made on first run with openssl, kept in
 *   ~/.salutis-connect-dev/. Chrome shows a warning once: Advanced → Proceed.
 * - *.localhost always resolves to this computer; nothing leaves it.
 *
 * Works with the dev build of the extension (pnpm --filter @salutis-connect/fse-extension build:dev).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = 'fse-test.localhost';
const PORT = Number(process.env.PORT || 4319);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const certDir = path.join(os.homedir(), '.salutis-connect-dev');
const keyFile = path.join(certDir, 'dev-portal-key.pem');
const certFile = path.join(certDir, 'dev-portal-cert.pem');

function ensureCertificate() {
  if (fs.existsSync(keyFile) && fs.existsSync(certFile)) return;
  fs.mkdirSync(certDir, { recursive: true, mode: 0o700 });
  const config = path.join(certDir, 'openssl.cnf');
  fs.writeFileSync(
    config,
    `[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=${HOST}\n[ext]\nsubjectAltName=DNS:${HOST}\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n`,
  );
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365', '-keyout', keyFile, '-out', certFile, '-config', config], { stdio: 'ignore' });
  fs.chmodSync(keyFile, 0o600);
}

/** A minimal valid PDF with a few lines of text. */
export function makePdf(lines) {
  const esc = (s) => s.replace(/[\\()]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e]/g, '?');
  const text = lines.map((l, i) => `BT /F1 ${i === 0 ? 16 : 11} Tf 56 ${780 - i * 22} Td (${esc(l)}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const DOCS = {
  'DOC-0001': ['Emocromo completo', 'Documento SINTETICO di prova - dati inventati', 'Data: 25/11/2026', 'Emoglobina 14.2 g/dL (13.0 - 17.0)', 'Leucociti 6.1 10^3/uL (4.0 - 10.0)', 'Piastrine 245 10^3/uL (150 - 400)'],
  'DOC-0002': ['Referto cardiologico', 'Documento SINTETICO di prova - dati inventati', 'Data: 18/11/2026', 'ECG nei limiti della norma.'],
  'DOC-0003': ['Analisi di laboratorio', 'Documento SINTETICO di prova - dati inventati'],
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  ensureCertificate();
  const page = fs.readFileSync(path.join(root, 'tests/synthetic-fixtures/fse/document-list.html'), 'utf8');
  https
    .createServer({ key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) }, (req, res) => {
      const url = new URL(req.url ?? '/', `https://${HOST}`);
      if (url.pathname === '/' || url.pathname === '/documenti') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(page);
      }
      const m = url.pathname.match(/^\/documenti\/(DOC-\d{4})\.pdf$/);
      if (m && DOCS[m[1]]) {
        res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${m[1]}.pdf"` });
        return res.end(makePdf(DOCS[m[1]]));
      }
      res.writeHead(404).end();
    })
    .listen(PORT, '127.0.0.1', () => {
      console.log(`Synthetic portal: https://${HOST}:${PORT}/documenti`);
      console.log('First time: Chrome warns about the certificate → Advanced → Proceed.');
    });
}
