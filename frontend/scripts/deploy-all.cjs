// Helper script invoked by `npm run deploy` to copy static UI files and deploy both Worker & Pages
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const assetsDir = path.join(root, '.cloudflare', 'output', 'v1', 'workers', 'default', 'assets');
const pagesDist = path.join(root, '.cloudflare', 'pages-dist');

function run(cmd) {
  execSync(cmd, { cwd: root, stdio: 'inherit' });
}

run('npx cf build');
run('npx cf deploy --prebuilt');

fs.rmSync(pagesDist, { recursive: true, force: true });
fs.mkdirSync(pagesDist, { recursive: true });

for (const item of ['index.html', 'nhac-nen.mp3', 'nhac-intro.mp3', 'invite.jpg', 'icon-64.png', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'manifest.webmanifest', 'quyen-rieng-tu.html', 'assets']) {
  const src = path.join(assetsDir, item);
  const dst = path.join(pagesDist, item);
  if (fs.existsSync(src)) {
    fs.cpSync(src, dst, { recursive: true });
  }
}

// The account API at the page's own address: pages/_worker.js hands it to the Worker deployed above
const pagesConfig = path.join(root, 'pages');
for (const item of ['_worker.js', '_routes.json']) fs.copyFileSync(path.join(pagesConfig, item), path.join(pagesDist, item));

// Run in pages/, where wrangler finds the settings of the Pages project
execSync('npx --yes wrangler pages deploy --project-name=raymondgame --branch=main --commit-dirty=true', { cwd: pagesConfig, stdio: 'inherit' });
