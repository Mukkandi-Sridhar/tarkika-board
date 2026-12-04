// Builds the native helper for this system.
//   macOS:   native/helper.swift → build/native/tkb-helper (Apple Vision handwriting + PDFKit)
//   Windows: native/windows (C#, .NET 8) → build/native/win-<arch>/tkb-helper.exe (Windows ink recogniser)
// On Windows it builds for this PC's arch; set TKB_HELPER_ARCHES=x64,arm64 to build more (the installers do).
// Without the .NET 8 SDK the Windows helper is skipped (the app runs, handwriting reading is off), unless
// TKB_HELPER_ARCHES is set: then a missing SDK is an error, so an installer never ships without it.
import { execSync } from 'node:child_process';

if (process.platform === 'darwin') {
  execSync('sh native/build.sh', { stdio: 'inherit' });
} else if (process.platform === 'win32') {
  const wanted = process.env.TKB_HELPER_ARCHES;
  const arches = (wanted || process.arch).split(',').map((a) => a.trim()).filter(Boolean);
  let hasDotnet = true;
  try {
    execSync('dotnet --version', { stdio: 'ignore' });
  } catch {
    hasDotnet = false;
  }
  if (!hasDotnet) {
    const msg = 'native helper: the .NET 8 SDK is needed to build tkb-helper.exe (https://dotnet.microsoft.com/download)';
    if (wanted) throw new Error(msg);
    console.log(`${msg}; skipped, so handwriting reading is off in this build`);
  } else {
    for (const arch of arches) {
      execSync(`dotnet publish native/windows/tkb-helper.csproj -c Release -r win-${arch} -o build/native/win-${arch} --nologo`, { stdio: 'inherit' });
    }
  }
} else {
  console.log(`native helper: not built on ${process.platform} (handwriting reading works on macOS and Windows, PDF import on macOS)`);
}
