// Read-only location check. Never creates directories or writes outside the workspace.
import { realpathSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const intendedRoot = 'D:\\Projects\\KeyPortal-Public';
const dataRoot = 'D:\\CodexData\\KeyPortal-Public';
const matches = process.platform === 'win32' && path.normalize(root).toLowerCase() === intendedRoot.toLowerCase();
const dataExists = existsSync(dataRoot);
const dataOnD = dataExists && /^[dD]:\\/.test(realpathSync(dataRoot));
console.log(JSON.stringify({ root, intendedRoot, sourceLocationMatches: matches, dataRoot, dataExists, dataOnD, writesPerformed: false }, null, 2));
if (!matches || !dataOnD) process.exitCode = 1;
