// Runs the game and opens a public link to it through Pinggy (free, no sign-up, uses the built-in ssh).
// Free links last 60 minutes; when one expires a new link is made automatically.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT) || 3000;

await import('./server.js');

let stopping = false;
function openTunnel() {
  // Pinggy's free tier takes a blank password; askpass.cmd types it so no one has to press Enter.
  const tunnel = spawn('ssh', [
    '-tt', '-p', '443',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'ServerAliveInterval=30',
    '-o', 'PubkeyAuthentication=no',
    '-o', 'PreferredAuthentications=password',
    '-R', `0:localhost:${PORT}`,
    'free@a.pinggy.io',
  ], {
    env: { ...process.env, SSH_ASKPASS: fileURLToPath(new URL('askpass.cmd', import.meta.url)), SSH_ASKPASS_REQUIRE: 'force', DISPLAY: 'none' },
  });
  let shown = false;
  const watch = (chunk) => {
    const link = String(chunk).match(/https:\/\/[a-z0-9-]+\.run\.pinggy-free\.link/);
    if (link && !shown) {
      shown = true;
      console.log(`\n  PLAY OVER THE INTERNET: ${link[0]}`);
      console.log('  Open this link yourself too, then host a game and send "Copy invite link" to friends.');
      console.log('  Keep this window open while you play. The link lasts 60 minutes, then a new one is made.\n');
    }
  };
  tunnel.stdout.on('data', watch);
  tunnel.stderr.on('data', watch);
  tunnel.on('error', () => {
    console.log('\nCould not run ssh. On Windows, turn on "OpenSSH Client" in Settings > System > Optional features.\n');
    process.exit(1);
  });
  tunnel.on('exit', () => {
    if (stopping) return;
    console.log('  The internet link closed. Making a new one in 3 seconds (friends will need the new link)…');
    setTimeout(openTunnel, 3000);
  });
  process.once('exit', () => {
    stopping = true;
    tunnel.kill();
  });
}
openTunnel();
