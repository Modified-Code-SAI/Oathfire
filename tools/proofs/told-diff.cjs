// Compares two reports of told.cjs (tools/proofs/README.md):
//
//   node tools/proofs/told-diff.cjs before.json after.json [second-run-of-before.json] [--title="..."]
//
// With a third report (a second run on the first build), methods that differ between the two runs of one build are
// set aside as the machine's doing, and named. Exits 1 if anything else differs. On GitHub it also writes what it
// found to the run's summary.
const fs = require('fs');
const said = [];
const log = console.log;
console.log = (...parts) => { said.push(parts.join(' ')); log(...parts); };
const title = (process.argv.find((a) => a.startsWith('--title=')) ?? '--title=What the player is told').slice('--title='.length);
const [a, b, a2] = process.argv.slice(2).filter((f) => !f.startsWith('--')).map((f) => (f ? JSON.parse(fs.readFileSync(f, 'utf8')) : null));
let differ = 0, same = 0, unsteady = 0, sameBefore = 0, soundBefore = 0, unsteadyBefore = 0;
for (const sitting of Object.keys(a)) {
  if (sitting === 'errors') continue;
  const x = a[sitting], y = b[sitting], z = a2?.[sitting];
  if (!y) { console.log(`${sitting}: missing from the second report`); differ++; continue; }
  for (const k of ['sound', 'tick', 'units', 'alive', 'opening']) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) { console.log(`${sitting}: ${k} ${JSON.stringify(x[k])} / ${JSON.stringify(y[k])}`); differ++; }
  for (const k of ['heroAt', 'words']) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) { console.log(`${sitting}: ${k} ${JSON.stringify(x[k])} / ${JSON.stringify(y[k])}`); differ++; }
  // While a sitting is made ready the sound starts up on the machine's own clock, so its inner workings are called a
  // time more or fewer from run to run. Everything else called then has to agree; they are counted and named apart.
  for (const name of [...new Set([...Object.keys(x.callsBefore ?? {}), ...Object.keys(y.callsBefore ?? {})])].sort()) {
    if (process.env.KIT_DOORS && name.startsWith('kit.') && !['kit.handle', 'kit.update', 'kit.reset', 'kit.prewarm'].includes(name)) continue;
    if (x.callsBefore[name] === y.callsBefore[name]) { sameBefore++; continue; }
    if (name.startsWith('audio.') || name.startsWith('music.')) { soundBefore++; if (process.env.SHOW_UNSTEADY) console.log(`  (sound starting up) ${sitting}: ${name} ${x.callsBefore[name]} / ${y.callsBefore[name]}`); continue; }
    // And whatever else differs there between two runs of one build is the machine's doing too.
    if (z && z.callsBefore?.[name] !== x.callsBefore[name]) { unsteadyBefore++; console.log(`  (unsteady before play) ${sitting}: ${name} ${x.callsBefore[name]} / ${y.callsBefore[name]}, and ${z.callsBefore?.[name]} in the second run of the first build`); continue; }
    differ++;
    console.log(`${sitting}, before play: ${name} ${x.callsBefore[name]} / ${y.callsBefore[name]}`);
    const ex = x.eventsBefore?.[name] ?? [], ey = y.eventsBefore?.[name] ?? [];
    for (let i = 0; i < Math.max(ex.length, ey.length); i++) if (ex[i] !== ey[i]) { console.log(`    first difference at its call ${i}:\n      ${ex[i]}\n      ${ey[i]}`); break; }
  }
  const names = new Set([...Object.keys(x.calls ?? {}), ...Object.keys(y.calls ?? {})]);
  for (const name of [...names].sort()) {
    // When the change is to how the effects are laid out inside, only their four doors can be compared.
    if (process.env.KIT_DOORS && name.startsWith('kit.') && !['kit.handle', 'kit.update', 'kit.reset', 'kit.prewarm'].includes(name)) continue;
    if (z && z.calls[name] !== x.calls[name]) { unsteady++; if (process.env.SHOW_UNSTEADY) console.log(`  (unsteady) ${sitting}: ${name} ${x.calls[name]} / ${z.calls[name]}`); continue; }
    if (x.calls[name] === y.calls[name]) { same++; continue; }
    differ++;
    console.log(`${sitting}: ${name} ${x.calls[name]} / ${y.calls[name]}`);
    const ex = x.events?.[name] ?? [], ey = y.events?.[name] ?? [];
    for (let i = 0; i < Math.max(ex.length, ey.length); i++) if (ex[i] !== ey[i]) { console.log(`    first difference at its call ${i}:\n      ${ex[i]}\n      ${ey[i]}`); break; }
  }
}
console.log(`In play: ${same} methods told the same in both. Before play: ${sameBefore} the same, and ${soundBefore} of the sound's own start-up set aside. ${differ} differ${a2 ? `, ${unsteady} in play and ${unsteadyBefore} before play set aside as unsteady between two runs of one build` : ''}; errors on the page: ${JSON.stringify(a.errors)} / ${JSON.stringify(b.errors)}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const last = said.pop() ?? '';
  const shown = said.slice(0, 80);
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n${differ ? `**${differ} differ.**` : '**Nothing differs.**'} ${last}\n\n${shown.length ? `\`\`\`\n${shown.join('\n')}${said.length > shown.length ? `\n… and ${said.length - shown.length} lines more` : ''}\n\`\`\`\n` : ''}\n`);
}
process.exit(differ ? 1 : 0);
