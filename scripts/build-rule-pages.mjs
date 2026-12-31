import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

// Build once per changed PDF, never in the player's browser. Keep originals
// for print/download. Poppler writes the page art and extracts search text.
const source = 'public/rules';
const output = 'public/rule-pages';
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7);
const args = ['-jpeg', '-jpegopt', 'quality=84,optimize=y', '-scale-to', '1760'];
const run = (tool, params) => execFileSync(tool, params, {
  encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  stdio: ['ignore', 'pipe', 'pipe'],
});
const teams = JSON.parse(readFileSync('src/data/kt24_teams.json', 'utf8'));
let count = 0, rendered = 0;
for (const {id, rulesPdf} of teams) {
  if (!rulesPdf || (only && id !== only)) continue;
  const file = join(source, id + '.pdf');
  if (rulesPdf !== '/rules/' + id + '.pdf' || !existsSync(file)) throw Error('Check rules PDF for ' + id);
  const dir = join(output, id);
  const index = join(dir, 'index.json');
  const version = createHash('sha256').update(readFileSync(file)).update(args.join(' ') + ':1').digest('hex').slice(0,12);
  if (existsSync(index)) {
    const cached = JSON.parse(readFileSync(index, 'utf8'));
    if (cached.version === version && cached.pages.length && cached.pages.every(p => existsSync(join(dir, p.file)))) {
      count += cached.pages.length;
      continue;
    }
  }
  mkdirSync(dir, {recursive:true});
  let text;
  try {
    text = run('pdftotext', ['-raw', '-enc', 'UTF-8', file, '-']);
    run('pdftocairo', [...args, file, join(dir, version)]);
  } catch (error) {
    if (error.code !== 'ENOENT' || process.env.CI) throw error;
    console.warn('Install Poppler for page images. The text view and original PDFs are still available.');
    break;
  }
  const blocks = text.split('\f');
  if (!blocks.at(-1).trim()) blocks.pop();
  const files = readdirSync(dir).filter(f => f.startsWith(version + '-') && f.endsWith('.jpg'))
    .sort((a,b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!files.length || files.length !== blocks.length) throw Error('Incomplete pages for ' + id);
  const pages = files.map((file, i) => ({ file, text: blocks[i].replace(/\s+/g, ' ').trim() }));
  writeFileSync(index, JSON.stringify({ version, pages }));
  count += pages.length;
  rendered += pages.length;
  console.log(id, pages.length, 'pages');
}
console.log('Rules pages ready:', count, 'newly rendered:', rendered);
