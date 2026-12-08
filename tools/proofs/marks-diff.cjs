// Compares two reports of room-marks.mts (tools/proofs/README.md):
//
//   node tools/proofs/marks-diff.cjs before.json after.json [--title="..."]
//
// Says, room by room, whether the two copies played out the same, to the byte, and for a room that did not, where it
// first went apart. Exits 1 if any room differs. On GitHub it also writes what it found to the run's summary.
const fs = require('node:fs');

const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const title = (process.argv.find((a) => a.startsWith('--title=')) ?? '--title=Rooms').slice('--title='.length);
const [a, b] = files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
const lines = [];
let same = 0, differ = 0, ticks = 0, bytes = 0;
for (const name of [...new Set([...Object.keys(a), ...Object.keys(b)])]) {
  const x = a[name], y = b[name];
  if (!x || !y) { lines.push(`- **${name}**: only in the ${x ? 'first' : 'second'} report`); differ++; continue; }
  const ok = x.sent === y.sent && x.state === y.state && x.ticks === y.ticks && JSON.stringify(x.log) === JSON.stringify(y.log);
  if (ok) { same++; ticks += x.ticks; bytes += x.bytes; continue; }
  differ++;
  const at = x.marks.findIndex((m, i) => m !== y.marks[i]);
  let line = `- **${name}**: differs (what it sent ${x.sent === y.sent ? 'the same' : 'differs'}, how it stood ${x.state === y.state ? 'the same' : 'differs'}, ticks ${x.ticks} / ${y.ticks})`;
  if (at >= 0) line += `, first apart by about ${at * 10} s of play`;
  for (let i = 0; i < Math.max(x.log.length, y.log.length); i++) {
    if (x.log[i] !== y.log[i]) { line += `\n  - ${x.log[i] ?? '(nothing)'}\n  - ${y.log[i] ?? '(nothing)'}`; break; }
  }
  lines.push(line);
}
const head = differ
  ? `${differ} of ${same + differ} rooms played out differently; ${same} the same.`
  : `All ${same} rooms played out the same, to the byte: ${ticks.toLocaleString('en')} ticks and ${(bytes / 1e6).toFixed(0)} MB sent.`;
const text = `### ${title}\n\n${head}\n\n${lines.join('\n')}\n`;
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
process.exit(differ ? 1 : 0);
