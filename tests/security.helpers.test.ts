import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { stationState } from '../src/lib/stationState';

describe('security baseline', () => {
  it('uses one station runtime state singleton', () => {
    stationState.activeStaffCalls.set('TEST', { stationName: 'Test', time: new Date() });
    expect(stationState.activeStaffCalls.has('TEST')).toBe(true);
  });

  it('keeps the environment example free of real-looking secrets', () => {
    const envExample = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf8');
    expect(envExample).not.toContain('oC5fXS');
    expect(envExample).toContain('replace-with-a-random-secret');
    expect(envExample).toContain('POD_TOKEN');
  });

  it('does not expose a hardcoded staff PIN or bootstrap password', () => {
    const terminal = fs.readFileSync(path.join(process.cwd(), 'src/app/api/terminal/route.ts'), 'utf8');
    const makeAdmin = fs.readFileSync(path.join(process.cwd(), 'scripts/make-admin.mjs'), 'utf8');
    expect(terminal).not.toContain("STAFF_PIN");
    expect(terminal).not.toContain('1234');
    expect(makeAdmin).not.toContain('Admin#Initial2026');
  });

  it('configures Electron reception data storage', () => {
    const main = fs.readFileSync(path.join(process.cwd(), 'electron/main.js'), 'utf8');
    expect(main).toContain("app.getPath('userData')");
    expect(main).toContain("app.getPath('appData'), 'Udhyana Games Reception'");
    expect(main).toContain('reception-data.json');
    expect(main).toContain('terminal:save-app-state');
  });

  it('keeps packaged reception data in a copyable folder beside the app', () => {
    const main = fs.readFileSync(path.join(process.cwd(), 'electron/main.js'), 'utf8');
    const packaging = fs.readFileSync(path.join(process.cwd(), 'scripts/post-build-copy.mjs'), 'utf8');
    expect(main).toContain('reception-portable.json');
    expect(main).toContain("path.join(PORTABLE_FOLDER_DIR, 'ReceptionData')");
    expect(main).toContain('DEFAULT_APP_USER_DATA_DIR');
    expect(main).toContain("path.join(legacyDir, 'reception-data.json')");
    expect(packaging).toContain("'Udhyana Reception Folder'");
    expect(packaging).toContain("path.join(appFolderDestination, 'ReceptionData')");
  });

  it('uses the Electron data store instead of browser storage for reception state', () => {
    const app = fs.readFileSync(path.join(process.cwd(), 'electron/app/app.js'), 'utf8');
    expect(app).toContain('loadAppState');
    expect(app).toContain('saveAppState');
    expect(app).toContain('upcomingBookings: state.upcomingBookings');
  });

  it('restores the last valid desktop reception tab after a renderer reload', () => {
    const app = fs.readFileSync(path.join(process.cwd(), 'electron/app/app.js'), 'utf8');
    expect(app).toContain('activeTab: state.activeTab');
    expect(app).toContain('lastDeskTab: state.lastDeskTab');
    expect(app).toContain('switchTab(deskTabToRestore(state.activeTab))');
  });

  it('does not package live local database files into the reception executable', () => {
    const builder = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'electron-builder.json'), 'utf8'));
    expect(builder.files).not.toContain('local_database/**/*');
    expect(builder.files).toContain('local_database/*.example.json');
  });

  it('does not expire offline mutations after a fixed 24-hour window', () => {
    const syncManager = fs.readFileSync(
      path.join(process.cwd(), 'src/lib/local-db/sync-manager.ts'),
      'utf8'
    );
    expect(syncManager).not.toContain('cleanupStaleMutations');
    expect(syncManager).not.toContain('Exceeded maximum retry limit');
  });

  it('does not force the Electron fallback to exactly four stations', () => {
    const fallback = fs.readFileSync(
      path.join(process.cwd(), 'electron/app/app.js'),
      'utf8'
    );
    expect(fallback).not.toContain('state.consoles.length !== 4');
  });

  it('launcher scripts verify required Node and Electron runtimes', () => {
    const server = fs.readFileSync(path.join(process.cwd(), 'Launchers', '1_START_LOUNGE_SERVER.bat'), 'utf8');
    const reception = fs.readFileSync(path.join(process.cwd(), 'Launchers', 'LAUNCH_RECEPTION.bat'), 'utf8');
    expect(server).toContain('where node');
    expect(server).toContain('UDHYANA_STATION_POD');
    expect(reception).toContain('node_modules\\electron\\dist\\electron.exe');
  });

  it('pod test scripts do not require a hardcoded lounge IP', () => {
    const testPod = fs.readFileSync(
      path.join(process.cwd(), 'UDHYANA_STATION_POD/TEST_POD_NOW.bat'),
      'utf8'
    );
    expect(testPod).not.toContain('192.168.1.28');
  });
});
