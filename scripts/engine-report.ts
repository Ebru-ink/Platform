/**
 * Prints what the FairProof and FairGuard engines compute for the demo team.
 * The presentation narration quotes these numbers, so run this after any data change:
 *   npm run engine:report
 */
import { team, tasks } from '../src/data/atlas.ts';
import { contributionReport, explainContribution, round1 } from '../src/engine/fairproof.ts';
import { alerts, forecast, pct, planRebalance } from '../src/engine/fairguard.ts';

const proof = contributionReport(team, tasks);
console.log('\nFairProof — verified contribution');
for (const m of proof.members) {
  console.log(
    `  ${m.member.first.padEnd(8)} closed ${String(m.tasksClosed).padStart(2)}  claimed ${round1(m.claimed)
      .toString()
      .padStart(5)}  VCS ${round1(m.vcs).toString().padStart(5)}  share ${pct(m.share).padStart(4)}  claimed-share ${pct(
      m.claimedShare,
    ).padStart(4)}  conf ${pct(m.confidence).padStart(4)}  pending ${m.pendingTasks}`,
  );
  for (const r of explainContribution(m)) console.log(`      · ${r}`);
}

const f = forecast(team, tasks);
console.log(`\nFairGuard — balance ${f.balance}, tasks at risk ${f.tasksAtRisk}`);
for (const m of f.members) {
  console.log(
    `  ${m.member.first.padEnd(8)} peak ${pct(m.peak.ratio).padStart(4)} on ${m.peak.day}  ` +
      m.points.map((p) => pct(p.ratio).padStart(4)).join(' '),
  );
}
for (const a of alerts(f)) {
  console.log(`  ALERT ${a.member.first} → ${pct(a.ratio)} by ${a.weekday}; room: ${a.roomWith.first} ${pct(a.roomRatio)}`);
}

const plan = planRebalance(team, tasks);
console.log(`\nPlan: balance ${plan.before.balance} → ${plan.after.balance}, at risk ${plan.before.tasksAtRisk} → ${plan.after.tasksAtRisk}`);
for (const s of plan.suggestions) {
  console.log(`  ${s.kind.toUpperCase()} ${s.taskId} ${s.taskTitle} : ${s.from} → ${s.to} (${s.share})  ${s.balanceBefore} → ${s.balanceAfter}`);
  for (const r of s.reasons) console.log(`      · ${r}`);
}
for (const m of plan.after.members) {
  console.log(`  after ${m.member.first.padEnd(8)} peak ${pct(m.peak.ratio).padStart(4)} on ${m.peak.day}`);
}
