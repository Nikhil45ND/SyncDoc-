import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const npmCmd = isWindows ? 'npm.cmd' : 'npm';

const serverProc = spawn(npmCmd, ['run', 'dev:server'], {
  stdio: 'inherit',
  shell: isWindows,
});

const clientProc = spawn(npmCmd, ['run', 'dev:client'], {
  stdio: 'inherit',
  shell: isWindows,
});

function shutdown(signal) {
  if (!serverProc.killed) serverProc.kill(signal);
  if (!clientProc.killed) clientProc.kill(signal);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

serverProc.on('exit', (code) => {
  if (code !== null && code !== 0) {
    shutdown('SIGTERM');
    process.exit(code);
  }
});

clientProc.on('exit', (code) => {
  if (code !== null && code !== 0) {
    shutdown('SIGTERM');
    process.exit(code);
  }
});
