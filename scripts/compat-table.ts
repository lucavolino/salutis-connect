import fs from 'node:fs';
import path from 'node:path';
import { repoRoot, updateReadme } from './connectors.js';

const file = path.join(repoRoot, 'README.md');
fs.writeFileSync(file, updateReadme(fs.readFileSync(file, 'utf8')));
console.log('README compatibility table updated.');
