import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as S from './lib/store.js';
const wb = fs.mkdtempSync(path.join(os.tmpdir(),'eff-probe3-'));
const led = (ts, taskId, kind, summary) => fs.appendFileSync(path.join(wb,'ledger.jsonl'), JSON.stringify({ts,taskId,kind,summary})+'\n');
// 昨天的 task 与事件
led('2026-12-23 10:00', 'T-20261223-001', 'task_created', '建卡');
led('2026-12-23 10:30', 'T-20261223-001', 'action', '干活1');
led('2026-12-23 11:00', 'T-20261223-001', 'outcome', '回执1');
led('2026-12-24 10:00', 'T-20261224-002', 'task_created', '建卡2');
led('2026-12-24 10:20', 'T-20261224-002', 'action', '干活2');
// 任务卡（让 title 出现）
fs.mkdirSync(path.join(wb,'tasks'),{recursive:true});
fs.writeFileSync(path.join(wb,'tasks','T-20261223-001-旧任务.md'),'# T-20261223-001 旧任务\n\n- 状态：完成\n','utf8');
fs.writeFileSync(path.join(wb,'tasks','T-20261224-002-昨日任务.md'),'# T-20261224-002 昨日任务\n\n- 状态：进行中\n','utf8');
const r0 = S.timeReport(wb, {});
console.log('no-period rows:', r0.rows.map(r=>r.id), 'totals:', JSON.stringify(r0.totals));
const r1 = S.timeReport(wb, { period: '2026-12-24 ～ 2026-12-24' });
console.log('period-24th rows:', r1.rows.map(r=>[r.id,r.waitMin,r.spanMin,r.actions]), 'totals:', JSON.stringify(r1.totals));
const r2 = S.timeReport(wb, { period: '2026-12-23 ～ 2026-12-24' });
console.log('period-both rows:', r2.rows.map(r=>[r.id,r.waitMin,r.spanMin]), 'totals:', JSON.stringify(r2.totals));
const r3 = S.timeReport(wb, { period: '垃圾2026-13-40日期' });
console.log('invalid-period rows:', r3.rows.map(r=>r.id), 'note:', r3.note);
const r4 = S.timeReport(wb, { period: '2026-12-24 ～ 2026-12-23' });
console.log('reversed-period rows:', r4.rows.map(r=>r.id), 'note:', r4.note);
