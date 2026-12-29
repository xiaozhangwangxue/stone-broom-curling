// selftest.mjs — node runner: `node selftest.mjs` from game/.
import { runSelfTests } from './src/selftest.js';
const out = runSelfTests();
console.log(out.lines.join('\n'));
process.exit(out.fail === 0 ? 0 : 1);
