// Builds the native helper where it exists (macOS: Apple Vision handwriting + PDFKit). Elsewhere: skipped.
import { execSync } from 'node:child_process';
if (process.platform === 'darwin') execSync('sh native/build.sh', { stdio: 'inherit' });
else console.log(`native helper: not built on ${process.platform} (handwriting reading and PDF import are macOS-only for now)`);
