export const RULE_GLOSSARY = {
  'heavy':          'Moving and using this weapon are mutually exclusive during an activation or counteraction, except for the move shown in brackets. Guard is allowed.',
  'ceaseless':      'Re-roll any of your attack dice results of one result (e.g. all results of 2).',
  'balanced':       'Re-roll one of your attack dice.',
  'rending':        'If you retain any critical successes, you can retain one of your normal successes as a critical success instead.',
  'stun':           'If you retain any critical successes, subtract 1 from the target\'s APL until the end of its next activation.',
  'silent':         'An operative can perform the Shoot action with this weapon while it has a Conceal order.',
  'brutal':         'Your opponent can only block with critical successes.',
  'limited':        'After using this weapon the stated number of times, the operative no longer has it.',
  'relentless':     'Re-roll any of your attack dice.',
  'seek light':     'Ignore Light terrain for targeting concealed operatives. Cover saves still apply.',
  'seek':           'Ignore terrain cover for targeting concealed operatives. Cover saves still apply.',
  'piercing crits': 'If you retain one or more critical successes, the defender rolls X fewer defence dice in total.',
  'piercing':       'The defender rolls X fewer defence dice.',
  'lethal':         'Your successes equal to or greater than X are critical successes, e.g. Lethal 5+.',
  'blast':          'After the primary shot, roll separately for each other operative visible to the primary target within X″ of it. Include friendlies and concealed operatives. Apply the primary target’s cover and obscured status.',
  'torrent':        'Choose additional valid targets within X″ of the primary target and outside friendly control range. Resolve each shot separately in any order.',
  'devastating':    'Each retained critical success immediately inflicts X damage on the target. If it starts with a distance (e.g. 1" Devastating X), inflict X damage on that operative and each other operative visible and within that distance.',
  'saturate':       'The defender cannot retain cover saves.',
  'hot':            'After use, roll one D6: if the result is less than the weapon\'s Hit stat, inflict damage on this operative equal to the result × 2.',
  'shock':          'The first time you strike with a critical success in each sequence, also discard one of your opponent\'s unresolved normal successes (or a critical success if there are none).',
  'severe':         'With no critical successes, upgrade one normal success to critical. This triggers Devastating and Piercing Crits, but neither Punishing nor Rending.',
  'punishing':      'If you retain any critical successes, you can retain one of your fails as a normal success instead of discarding it.',
  'accurate':       'You can retain up to X attack dice as normal successes without rolling them. If more than one source gives this weapon Accurate, you can use Accurate 2 instead.',
  'range':          'Only operatives within X" of the active operative can be valid targets.',
  'vantage':        'Against an Engage order, shooting from at least 2″ higher grants Accurate 1, or Accurate 2 at 4″. From 2″ above, Light cover alone cannot hide a visible concealed target, but it can retain two normal saves or one critical save. When shooting up, a rampart above the targeting line within the target’s control range intervenes. A qualifying Heavy rampart gives Heavy cover.',
  'anti-psyker': 'Against an operative with the PSYKER keyword, this weapon gains Lethal 5+.',
  'psychic': 'A psychic action, weapon or rule. Check the target and nearby operatives for restrictions on PSYCHIC effects.',
  'psyker': 'An operative keyword. It identifies targets for rules such as Anti-PSYKER.',
  'support': 'A keyword for abilities that other rules can affect, such as a Comms Device extending a qualifying distance. Use the limits in the ability.',
  'strategic gambit': 'Use in the Gambit step of the Strategy phase, alternating with your opponent. Each gambit can normally be used once per turning point.',
  'counteract': 'When all your operatives are expended and the opponent still has ready ones, an expended operative on Engage can take a free 1 AP action instead of activating. Once per operative each turning point, with a 2″ movement limit.',
  'control range': 'An operative controls a target it can see within 1″ of itself.',
  'cover': 'Check for intervening terrain within the target’s control range. Usually the defender can keep one normal save without rolling it. Cover can also protect a concealed operative from targeting.',
  'obscured': 'Intervening Heavy terrain can obscure the target. The attacker discards one successful attack die and keeps critical successes as normal successes instead.',
  'heavy terrain': 'Can provide cover or obscure a target, depending on the firing line and distance.',
  'light terrain': 'Can provide cover, but does not normally obscure a target.',
  'engage': 'This order allows offensive actions such as shooting and charging. A visible operative on Engage can generally be targeted even in cover.',
  'conceal': 'Normally prevents shooting and charging. A concealed operative in cover is normally protected from being targeted.',
  'ready': 'Available to activate this turning point. Operatives normally become ready in the Ready step of Strategy.',
  'expended': 'The operative has finished its activation. It may still be able to retaliate or counteract.',
  'wounded': 'This operative has fewer wounds left than it started with.',
  'injured': 'With less than half its starting wounds, an operative loses 2″ of Move and its weapons hit one step worse.',
  'incapacitated': 'At zero wounds, remove the operative after resolving any rules triggered by its incapacitation.',
  'apl': 'Action Point Limit sets how many AP an operative can spend in an activation. It also counts towards marker control. Total changes to normal APL are capped at +1 or −1.',
  'ap': 'Action points pay for actions during an activation. A free action costs 0 AP but still follows its other restrictions.',
  'cp': 'Command points pay for ploys such as Command Re-roll. Unused CP carry over.',
  'vp': 'Victory points measure your score from the mission and your other objectives.',
  're-roll': 'Roll the specified dice again and use the new results. A die cannot normally be re-rolled twice.',
  'reposition': 'Move up to the operative’s Move stat. Normally costs 1 AP and cannot be combined with Charge or Fall Back in the same activation.',
  'dash': 'A short move of up to 3″ for 1 AP. You cannot normally Dash and Charge in the same activation.',
  'fall back': 'Move out of an enemy’s control range for 2 AP. You must finish outside enemy control range.',
  'charge': 'Move up to Move + 2″ and finish in enemy control range. Normally costs 1 AP and requires Engage.',
  'shoot': 'Use a ranged weapon against a valid target. Normally costs 1 AP and requires Engage.',
  'fight': 'Spend 1 AP to fight an enemy in control range. Both operatives use melee weapons and alternate resolving successes.',
  'retaliate': 'Use a melee weapon to defend against a Fight action. You can strike or block without spending AP.',
  'pick up marker': 'Pick up an eligible marker you control within control range. Check the mission for restrictions.',
  'free action': 'Costs no AP. Other restrictions still apply unless the rule says otherwise.',
  'critical success': 'Usually a roll of 6. Weapon rules such as Lethal can change which successes count as critical.',
  'normal success': 'A successful die that is not critical. In combat, it can strike for normal damage or normally block one normal success.',
};

const aliases = {
  sat:'saturate', hvy:'heavy', sil:'silent', bal:'balanced', rnd:'rending', rend:'rending',
  sev:'severe', prc:'piercing', prccrit:'piercing crits', lim:'limited', tor:'torrent',
  dev:'devastating', acc:'accurate', rng:'range',
};
const title = key => key.replace(/\b\w/g, c => c.toUpperCase());
const bare = name => name.replace(/\*/g, '').trim();
const localName = name => bare(name).replace(/^Tor(?=\s*\d)/i,'Torrent').replace(/\s+/g, '').toLowerCase();

// Starred rules belong to the specific card. For instance, Torrent 0" can
// mean different things on two operatives. Never borrow another card's text.
export function weaponTip(tag, abilities = []) {
  const raw = tag.trim();
  if (raw.includes('*') || /^anti-psyker$/i.test(raw)) {
    const local = abilities.find(a => a?.text && localName(a.name) === localName(raw));
    if (local) return { label: bare(local.name), text: local.text };
    if (!/^anti-psyker$/i.test(bare(raw))) return { label: raw };
  }
  const expanded = bare(raw).replace(/^(\d+["″”]\s*)?([a-z]+)(?=[\s\d(]|$)/i, (whole, distance, word) => {
    const key = aliases[word.toLowerCase()];
    return key ? (distance || '') + title(key) + ' ' : whole;
  }).replace(/\(\s*Repos\s*\)/i, '(Reposition only)').replace(/\(Dash\)/i, '(Dash only)')
    .replace(/([a-z])(?=\d)/ig,'$1 ').replace(/\s+/g,' ').trim();
  const key = expanded.replace(/^\d+["″”]\s*/, '').replace(/\s*\(.*$/, '').replace(/\s*\d+["″”+]?$/, '').trim().toLowerCase();
  const description = Object.hasOwn(RULE_GLOSSARY, key) ? RULE_GLOSSARY[key] : undefined;
  const value = expanded.match(/(\d+)["″”+]?$/)?.[1];
  return { label: expanded, text: value ? description?.replace(/\bX\b/g, value) : description };
}

const escape = s => s.replace(/[.*+?^${}|[\]\\]/g, '\\$&');
const variants = {
  counteracting:'counteract', retaliating:'retaliate', retaliation:'retaliate',
  'critical successes':'critical success', 'normal successes':'normal success',
  're-rolls':'re-roll', reroll:'re-roll', 'free actions':'free action',
};
const words = [...Object.keys(RULE_GLOSSARY), ...Object.keys(variants)].sort((a,b)=>b.length-a.length);
const core = new RegExp(
  '\\b(?:(?:\\d+["″”]\\s+)?(?:devastating|dev|tor(?:rent)?|range|rng|blast|accurate|acc|lethal|piercing(?: crits)?|prc(?:crit)?|lim(?:ited)?)\\s*\\d+\\b[+"″”]?'
  + '|(?:heavy|hvy)\\s*\\((?:dash|repos(?:ition)?)(?: only)?\\)'
  + '|(?:\\d+\\s*)?(?:AP|CP|VP)\\b'
  + '|(?:' + words.map(escape).join('|') + ')\\b)', 'gi'
);

// Return non-overlapping spans so a compound term opens one complete rule.
// Keep generic words like "range" in ordinary prose out of the weapon glossary.
export function ruleMentions(text, references = []) {
  const hits = [];
  const add = (m, description) => hits.push({ i:m.index, len:m[0].length, val:m[0], text:description });
  const names = new Map();
  for (const ref of references) {
    if (!ref?.name || !ref.text || ref.text === text) continue;
    const name = bare(ref.name).replace(/^\[\w+\]\s*/, '');
    if (name.length >= 4 && (name.includes(' ') || ref.name.includes('*') || /^[A-Z][a-z]+$/.test(name))) {
      names.set(name.toLowerCase(), ref.text);
    }
  }
  if (names.size) {
    const rx = new RegExp('\\b(?:' + [...names.keys()].sort((a,b)=>b.length-a.length).map(escape).join('|') + ')(?!\\w)', 'gi');
    for (const m of text.matchAll(rx)) {
      if (/^[A-Z]/.test(m[0])) add(m, names.get(m[0].toLowerCase()));
    }
  }
  for (const m of text.matchAll(core)) {
    const key = m[0].toLowerCase().replace(/^\d+\s*(?=(?:ap|cp|vp)$)/,'');
    const after = text.slice(m.index + m[0].length);
    if (key === 'range' && !/^\s+(?:x|weapon rule)\b/i.test(after)) continue;
    if (key === 'heavy' && /^\s+(?:bolter|bolt|barricade|gunner|weapon[s]?\b(?! rule)|intercessor|flamer|stub[b]?er|plasma)/i.test(after)) continue;
    if (key === 'stun' && /^\s+grenade/i.test(after)) continue;
    if (key === 'blast' && /^\s+(?:pistol|weapon|marker)/i.test(after)) continue;
    if (/^(?:charge|dash|shoot|fight|ready)$/.test(key) && /^[a-z]/.test(m[0])) continue;
    if (hits.some(h => m.index < h.i+h.len && m.index+m[0].length > h.i)) continue;
    const description = RULE_GLOSSARY[variants[key] || key] || weaponTip(m[0]).text;
    if (description) add(m, description);
  }
  return hits.sort((a,b)=>a.i-b.i);
}
