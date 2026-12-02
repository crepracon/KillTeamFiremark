// Team Rules PDF cross-check + rename tool.
// Usage:
//   node scripts/rename-team-rules.mjs prove          -> Step 1: Canoptek Circle only, writes the file
//   node scripts/rename-team-rules.mjs audit          -> Step 2: dry-run report for all PDFs, writes nothing
//   node scripts/rename-team-rules.mjs apply           -> Step 3: writes CONFIRMED (+ approved REVIEW via --approve)
//   node scripts/rename-team-rules.mjs apply --approve=<parsedName>,<parsedName>  -> also apply specific REVIEW rows
//   Add --src=<folder> to any mode to read PDFs from <folder> instead of the
//   default "Killteam Team Rules" (e.g. a staging folder of freshly downloaded files).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFParse } from 'pdf-parse';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const srcArg = process.argv.find((a) => a.startsWith('--src='));
const SRC_DIR = srcArg ? path.resolve(ROOT, srcArg.slice('--src='.length)) : path.join(ROOT, 'Killteam Team Rules');
const DEST_DIR = path.join(ROOT, 'public', 'rules');
const TEAMS_PATH = path.join(ROOT, 'src', 'data', 'kt24_teams.json');

const FILLER_TOKENS = new Set([
  'eng', 'kill', 'killl', 'killteam', 'kt', 'team', 'teamrules', 'rules', 'online',
]);
const CONTENT_STOPWORDS = new Set(['of', 'the', 'and']);

const FILENAME_RE = /^eng_(?:\d{2}-\d{2}_)?(.+?)-[a-z0-9]{6,}-[a-z0-9]{6,}(?: \(\d+\))?\.pdf$/i;

function tokensFromMiddle(middle) {
  return middle
    .split(/[_-]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
}

function parseFilename(filename) {
  const m = filename.match(FILENAME_RE);
  if (!m) return null;
  const rawTokens = tokensFromMiddle(m[1]);
  const meaningfulTokens = rawTokens.filter((t) => !FILLER_TOKENS.has(t));
  const parsedName = meaningfulTokens.join(' ');
  const keywords = meaningfulTokens.filter((t) => !CONTENT_STOPWORDS.has(t));
  return { parsedName, keywords, rawTokens };
}

function normalize(str) {
  return str
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9 ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function loadTeams() {
  return JSON.parse(fs.readFileSync(TEAMS_PATH, 'utf8'));
}

const stem = (w) => (w.endsWith('s') && w.length > 3 ? w.slice(0, -1) : w);

function matchTeam(parsedName, teams) {
  const normParsed = normalize(parsedName);
  const exact = teams.find((t) => normalize(t.name) === normParsed);
  if (exact) return { team: exact, exact: true };

  // squashed: catches concatenated tokens like "warpcoven" vs "Warp Coven"
  const squashedParsed = normParsed.replace(/\s+/g, '');
  const squashed = teams.find((t) => normalize(t.name).replace(/\s+/g, '') === squashedParsed);
  if (squashed) return { team: squashed, exact: false };

  // fuzzy: every parsed token (singular-stemmed) appears in team name, or vice versa
  const parsedSet = new Set(normParsed.split(' ').map(stem));
  let best = null;
  for (const t of teams) {
    const nameSet = new Set(normalize(t.name).split(' ').map(stem));
    const overlap = [...parsedSet].filter((w) => nameSet.has(w)).length;
    const covers = overlap === parsedSet.size || overlap === nameSet.size;
    if (covers && overlap > 0) {
      if (!best || overlap > best.overlap) best = { team: t, overlap };
    }
  }
  return best ? { team: best.team, exact: false } : null;
}

async function extractText(pdfPath) {
  const buf = fs.readFileSync(pdfPath);
  const parser = new PDFParse({ data: buf });
  try {
    const result = await parser.getText();
    return result.text || '';
  } catch (err) {
    return '';
  } finally {
    await parser.destroy();
  }
}

function checkKeywords(keywords, text) {
  const lower = text.toLowerCase();
  const missing = keywords.filter((k) => !lower.includes(k));
  return { missing, found: keywords.filter((k) => lower.includes(k)) };
}

async function analyzeFile(filename, teams) {
  const parsed = parseFilename(filename);
  if (!parsed) {
    return { filename, status: 'NO MATCH', reason: 'filename did not match expected pattern' };
  }
  const { parsedName, keywords } = parsed;
  const matchResult = matchTeam(parsedName, teams);
  const pdfPath = path.join(SRC_DIR, filename);
  const text = await extractText(pdfPath);
  const textIsThin = text.replace(/\s+/g, '').length < 50;
  const { missing, found } = checkKeywords(keywords, text);

  if (!matchResult) {
    return {
      filename, parsedName, keywords, found, missing,
      team: null, status: 'NO MATCH',
    };
  }

  const { team, exact } = matchResult;

  let status;
  if (textIsThin) {
    status = 'REVIEW';
  } else if (exact && missing.length === 0) {
    status = 'CONFIRMED';
  } else if (!exact) {
    status = 'REVIEW';
  } else if (missing.length > 0) {
    // exact record match but keywords absent from text -> likely wrong file
    status = 'CONFLICT';
  } else {
    status = 'REVIEW';
  }

  return {
    filename, parsedName, keywords, found, missing,
    team, exact, textIsThin, status,
  };
}

async function main() {
  const mode = process.argv[2];
  const teams = loadTeams();
  const files = fs.readdirSync(SRC_DIR).filter((f) => f.toLowerCase().endsWith('.pdf'));

  if (mode === 'prove') {
    const target = files.find((f) => f.includes('canoptek_circle'));
    if (!target) throw new Error('Canoptek Circle PDF not found in input folder');
    const result = await analyzeFile(target, teams);
    console.log(JSON.stringify({ ...result, team: result.team && { id: result.team.id, name: result.team.name } }, null, 2));
    if (result.status !== 'CONFIRMED') {
      console.log('\nNOT writing file: status is', result.status);
      return;
    }
    fs.mkdirSync(DEST_DIR, { recursive: true });
    const destPath = path.join(DEST_DIR, `${result.team.id}.pdf`);
    fs.copyFileSync(path.join(SRC_DIR, target), destPath);
    result.team.rulesPdf = `/rules/${result.team.id}.pdf`;
    fs.writeFileSync(TEAMS_PATH, JSON.stringify(teams, null, 2) + '\n');
    console.log(`\nCopied to ${destPath}`);
    console.log(`Set rulesPdf on ${result.team.id} (${result.team.name})`);
    return;
  }

  if (mode === 'audit' || mode === 'apply') {
    const results = [];
    for (const f of files) {
      results.push(await analyzeFile(f, teams));
    }

    // detect duplicate matches (two files -> same team id)
    const byTeam = new Map();
    for (const r of results) {
      if (r.team) {
        if (!byTeam.has(r.team.id)) byTeam.set(r.team.id, []);
        byTeam.get(r.team.id).push(r);
      }
    }

    console.log('filename -> parsed name -> keywords missing -> matched team -> status\n');
    for (const r of results) {
      const teamStr = r.team ? `${r.team.id} (${r.team.name})` : '(none)';
      const missingStr = r.missing && r.missing.length ? r.missing.join(', ') : '(none)';
      console.log(`${r.filename}`);
      console.log(`  parsed:  ${r.parsedName ?? '(unparseable)'}`);
      console.log(`  missing: ${missingStr}`);
      console.log(`  team:    ${teamStr}`);
      console.log(`  status:  ${r.status}`);
      console.log('');
    }

    const dupes = [...byTeam.entries()].filter(([, rs]) => rs.length > 1);
    if (dupes.length) {
      console.log('=== DUPLICATE MATCHES (two+ PDFs -> same team) ===');
      for (const [teamId, rs] of dupes) {
        console.log(`  ${teamId}: ${rs.map((r) => r.filename).join(' | ')}`);
      }
      console.log('');
    }

    const unmatchedTeams = teams.filter((t) => !byTeam.has(t.id));
    if (unmatchedTeams.length) {
      console.log('=== TEAMS WITH NO PDF MATCH ===');
      for (const t of unmatchedTeams) console.log(`  ${t.id} (${t.name})`);
      console.log('');
    }

    for (const tier of ['REVIEW', 'CONFLICT', 'NO MATCH']) {
      const rows = results.filter((r) => r.status === tier);
      if (rows.length) {
        console.log(`=== ${tier} (${rows.length}) ===`);
        for (const r of rows) console.log(`  ${r.filename}`);
        console.log('');
      }
    }

    if (mode === 'audit') return;

    // apply mode
    const approveArg = process.argv.find((a) => a.startsWith('--approve='));
    const approved = new Set((approveArg ? approveArg.slice('--approve='.length) : '').split(',').filter(Boolean));

    fs.mkdirSync(DEST_DIR, { recursive: true });
    let changed = false;
    for (const r of results) {
      const eligible = r.status === 'CONFIRMED' || (r.status === 'REVIEW' && approved.has(r.parsedName));
      if (!eligible || !r.team) continue;
      const destPath = path.join(DEST_DIR, `${r.team.id}.pdf`);
      fs.copyFileSync(path.join(SRC_DIR, r.filename), destPath);
      r.team.rulesPdf = `/rules/${r.team.id}.pdf`;
      changed = true;
      console.log(`Applied: ${r.filename} -> ${destPath} (${r.team.id})`);
    }
    if (changed) {
      fs.writeFileSync(TEAMS_PATH, JSON.stringify(teams, null, 2) + '\n');
    }
    return;
  }

  console.log('Usage: node scripts/rename-team-rules.mjs <prove|audit|apply> [--approve=name1,name2]');
}

main();
