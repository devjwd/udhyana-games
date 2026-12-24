import fs from 'fs';
import path from 'path';

const root = process.cwd();
const appFolderSource = path.join(root, 'dist-electron', 'win-unpacked');
const appFolderDestination = path.join(root, 'Udhyana Reception Folder');

function copyApplicationDirectory(source, destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (entry.name === 'ReceptionData' || entry.name === 'default_app.asar') continue;
    const sourcePath = path.join(source, entry.name);
    const destinationPath = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      copyApplicationDirectory(sourcePath, destinationPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(sourcePath, destinationPath);
    } else {
      throw new Error(`Unsupported packaged file type: ${sourcePath}`);
    }
  }
}

if (!fs.existsSync(path.join(appFolderSource, 'Udhyana Games Reception.exe'))) {
  console.error(`❌ Built reception folder not found: ${appFolderSource}`);
  process.exit(1);
}

copyApplicationDirectory(appFolderSource, appFolderDestination);
fs.mkdirSync(path.join(appFolderDestination, 'ReceptionData'), { recursive: true });
fs.writeFileSync(
  path.join(appFolderDestination, 'reception-portable.json'),
  JSON.stringify({ dataDirectory: 'ReceptionData' }, null, 2),
  'utf8'
);

console.log(`✅ Copy this entire folder to the reception PC: ${appFolderDestination}`);

