import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as S from './lib/store.js';
const wb = fs.mkdtempSync(path.join(os.tmpdir(),'eff-probe-'));
try {
  const r = S.teamOp(wb, { op:'set', member:'甲', status:'进行中', doing:'T-1' });
  console.log('set on fresh ok:', JSON.stringify(r.row));
  console.log('--- file ---'); console.log(fs.readFileSync(path.join(wb,'team.md'),'utf8'));
  console.log('parse:', JSON.stringify(S.teamList(wb).members));
} catch (e) { console.log('ERR:', e.message); }
