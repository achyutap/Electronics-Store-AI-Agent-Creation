// postinstall: create the gitignored src/config/agent.local.ts from the example if it is missing,
// so a fresh clone builds. It never overwrites an existing file.
import { copyFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../src/config');
const local = resolve(dir, 'agent.local.ts');
if (!existsSync(local)) {
  copyFileSync(resolve(dir, 'agent.example.ts'), local);
  console.log('Created src/config/agent.local.ts from the example: put your engine key in it (see ai-agent/README.md).');
}
