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

for (const item of ['index.html', 'bgm.mp3', 'match-found-valorant.mp3', 'invite.jpg', 'icon-64.png', 'icon-180.png', 'assets']) {
  const src = path.join(assetsDir, item);
  const dst = path.join(pagesDist, item);
  if (fs.existsSync(src)) {
    fs.cpSync(src, dst, { recursive: true });
  }
}

run('npx --yes wrangler pages deploy ".cloudflare/pages-dist" --project-name=raymondgame --branch=main --commit-dirty=true');
