import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as S from './lib/store.js';
const wb = fs.mkdtempSync(path.join(os.tmpdir(),'eff-probe2-'));
S.teamOp(wb, { op:'set', member:'甲' });
const t = fs.readFileSync(path.join(wb,'team.md'),'utf8');
console.log(t.split('\n').map((l,i)=>`${i}: ${JSON.stringify(l)}`).join('\n'));
const p = S.parseTeam(wb); console.log('hdr',p.hdr,'last',p.last,'rows',p.rows.length,'issues',JSON.stringify(p.issues));
