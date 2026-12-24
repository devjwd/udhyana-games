/* eslint-disable @typescript-eslint/no-require-imports */
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

async function generate() {
  const rootDir = path.join(__dirname, '..');
  const svgPath = path.join(rootDir, 'public', 'favicon.svg');
  const buildDir = path.join(rootDir, 'build');
  const electronAppDir = path.join(rootDir, 'electron', 'app');

  if (!fs.existsSync(buildDir)) fs.mkdirSync(buildDir, { recursive: true });
  if (!fs.existsSync(electronAppDir)) fs.mkdirSync(electronAppDir, { recursive: true });

  const appPng = path.join(electronAppDir, 'icon.png');

  // Render SVG to 512x512 PNG with sharp
  const png512 = await sharp(svgPath)
    .resize(512, 512, { fit: 'contain', background: { r: 8, g: 9, b: 13, alpha: 0 } })
    .png()
    .toBuffer();

  await sharp(svgPath)
    .resize(128, 128, { fit: 'contain', background: { r: 8, g: 9, b: 13, alpha: 0 } })
    .png()
    .toFile(appPng);

  console.log('PNG icon created in electron/app/');

  // Use Python Pillow to produce the Windows installer icon.
  const pyScript = `
import io, sys
from PIL import Image
img = Image.open(io.BytesIO(sys.stdin.buffer.read()))
img.save(r"${path.join(buildDir, 'icon.ico')}", format="ICO", sizes=[(16,16), (24,24), (32,32), (48,48), (64,64), (128,128), (256,256)])
print("ICO created successfully in build/")
  `;

  try {
    execFileSync('python', ['-c', pyScript], { input: png512, stdio: ['pipe', 'inherit', 'inherit'] });
  } catch {
    console.warn('Could not generate the Windows icon. Check Python and Pillow.');
  }
}

generate().catch(console.error);
