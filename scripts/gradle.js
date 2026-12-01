// Runs the Gradle wrapper on any OS: node scripts/gradle.js assembleRelease
// Uses the wrapper's full path so it works even when the shell does not run
// programs from the current folder (NoDefaultCurrentDirectoryInExePath).
const {spawnSync} = require('child_process');
const path = require('path');
const win = process.platform === 'win32';
const dir = path.join(__dirname, '..', 'android');
const wrapper = path.join(dir, win ? 'gradlew.bat' : 'gradlew');
const r = spawnSync(win ? `"${wrapper}"` : wrapper, process.argv.slice(2), {
  cwd: dir,
  stdio: 'inherit',
  shell: win,
});
process.exit(r.status === null ? 1 : r.status);
