import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as S from './lib/store.js';
const wb = (n) => fs.mkdtempSync(path.join(os.tmpdir(),`eff-p4-${n}-`));
// A: handoff from 不存在成员
{ const w=wb('a'); S.teamOp(w,{op:'set',member:'乙'});
  const r=S.teamOp(w,{op:'handoff',from:'不存在',to:'乙',content:'x'});
  console.log('A handoff from nonexistent ->', JSON.stringify(r.from), '| ledger last:', JSON.stringify(S.readLedger(w).slice(-1)[0].summary)); }
// B: 已有会话，set session:'' 能否清空；done 是否留 next
{ const w=wb('b'); S.teamOp(w,{op:'set',member:'甲',session:'session-abc',doing:'T-1',status:'进行中',next:'下一步'});
  const rb=S.teamOp(w,{op:'set',member:'甲',session:''});
  console.log('B after clear session:', JSON.stringify(rb.row.session), 'changed', JSON.stringify(rb.changed));
  S.teamOp(w,{op:'done',member:'甲'});
  const row=S.teamList(w).members[0]; console.log('B after done:', JSON.stringify({s:row.session,d:row.doing,st:row.status,n:row.next})); }
// C: 手改 team.md：未知状态 + 9 列
{ const w=wb('c'); S.teamOp(w,{op:'set',member:'甲'}); S.teamOp(w,{op:'set',member:'乙'});
  const f=path.join(w,'team.md'); let t=fs.readFileSync(f,'utf8');
  t=t.replace('| 空闲 | 2026-12-25','| 忙碌 | 2026-12-25'); // 甲
  t=t.replace(/(\| M-02 \| 乙 \| — \| — \| 空闲 \| [^|]+ \|)([^|\n]+)/, '$1$2 | 额外列');
  fs.writeFileSync(f,t,'utf8');
  const p=S.parseTeam(w); console.log('C issues', JSON.stringify(p.issues), 'rows', JSON.stringify(p.rows.map(r=>({m:r.member,st:r.status,next:r.next}))));
  const l=S.teamList(w); console.log('C counts', JSON.stringify(l.counts), 'total', l.total, 'blocked', l.blocked.length);
  try { S.teamOp(w,{op:'set',member:'丙'}); console.log('C write ok rows', S.parseTeam(w).rows.length); } catch(e){ console.log('C write err', e.message); } }
// D: set 无 member
{ const w=wb('d'); try { S.teamOp(w,{op:'set'}); console.log('D ok'); } catch(e){ console.log('D err', e.message); } }
// E: handoff to 用 session 匹配
{ const w=wb('e'); S.teamOp(w,{op:'set',member:'甲',session:'sess-1'});
  try { const r=S.teamOp(w,{op:'handoff',from:'甲',to:'sess-1',content:'y'}); console.log('E ok to', r.to); } catch(e){ console.log('E err', e.message); }
  console.log('E rows', JSON.stringify(S.teamList(w).members.map(r=>({m:r.member,b:r.blocked,st:r.status})))); }
// F: 重复成员行（手改）→ 更新哪行；set 用 session 更新时 member 变化？
{ const w=wb('f'); S.teamOp(w,{op:'set',member:'甲',session:'s1'});
  const f=path.join(w,'team.md'); let t=fs.readFileSync(f,'utf8');
  t=t.replace(/\n$/,'') + '\n| M-02 | 甲 | s2 | — | 空闲 | 2026-12-25 00:00 | — | — |\n';
  fs.writeFileSync(f,t,'utf8');
  const r=S.teamOp(w,{op:'set',member:'甲',doing:'Z'});
  console.log('F rows after set:', JSON.stringify(S.teamList(w).members.map(x=>[x.id,x.member,x.doing]))); }
