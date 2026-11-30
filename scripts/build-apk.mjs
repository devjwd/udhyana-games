import { execSync } from 'child_process';
import path from 'path';
import fs from 'fs';

console.log('=== Udhyana Staff Android APK Builder ===\n');

// 1. Locate Java (Prefer Java 21 for Gradle compatibility)
const candidateJavaHomes = [
  'C:\\Users\\devjw\\.jdks\\jbr-21.0.11',
  'C:\\Program Files\\Java\\jdk-21',
  'C:\\Program Files\\Android\\Android Studio\\jbr',
  process.env.JAVA_HOME,
].filter(Boolean);

let detectedJavaHome = null;
for (const cand of candidateJavaHomes) {
  if (fs.existsSync(path.join(cand, 'bin', 'java.exe'))) {
    detectedJavaHome = cand;
    break;
  }
}

if (!detectedJavaHome) {
  console.warn('⚠️ No Java installation detected in standard locations.');
} else {
  console.log(`✓ Using Java Runtime: ${detectedJavaHome}`);
  process.env.JAVA_HOME = detectedJavaHome;
}

// 2. Sync web assets into Android
console.log('\n[1/2] Syncing Mobile App assets into Android project...');
execSync('npx cap sync android', { stdio: 'inherit' });

// 3. Run Gradle assembleDebug
console.log('\n[2/2] Compiling Android APK via Gradle...');
const androidDir = path.join(process.cwd(), 'android');
const gradlewCmd = process.platform === 'win32' ? '.\\gradlew.bat' : './gradlew';

try {
  execSync(`${gradlewCmd} assembleDebug`, {
    cwd: androidDir,
    stdio: 'inherit',
    env: { ...process.env, JAVA_HOME: detectedJavaHome },
  });

  const apkPath = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
  if (fs.existsSync(apkPath)) {
    // Copy APK to root for easy access
    const distApk = path.join(process.cwd(), 'udhyana-staff.apk');
    fs.copyFileSync(apkPath, distApk);
    console.log(`\n🎉 SUCCESS! APK compiled and saved to: ${distApk}`);
  }
} catch (err) {
  console.error('\n❌ Gradle build encountered an error.', err.message);
  console.log('\nTip: You can also open the project directly in Android Studio using:');
  console.log('   npm run open:android');
}
