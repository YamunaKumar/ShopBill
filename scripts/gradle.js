// Runs the Gradle wrapper on any OS: node scripts/gradle.js assembleRelease
const { spawnSync } = require('child_process');
const path = require('path');
const win = process.platform === 'win32';
const r = spawnSync(win ? 'gradlew.bat' : './gradlew', process.argv.slice(2), {
  cwd: path.join(__dirname, '..', 'android'),
  stdio: 'inherit',
  shell: win,
});
process.exit(r.status === null ? 1 : r.status);
