import React, { useState, useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Download } from 'lucide-react';
import { weaponTip } from './lib/ruleTips.js';
import './TeamRulesReader.css';

const clean = s => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9]+/g, ' ').trim();

function TextEntries({ team, query, renderText, WeaponTags, Options }) {
  const sections = [
    ['Operatives', team.operatives],
    ['Ploys', team.ploys],
    ['Equipment', team.equipment],
  ];
  const matches = sections.map(([label, items]) => [label, items.filter(item => {
    if (!query) return true;
    const terms = [item.name, item.text, item.keywords];
    for (const w of item.weapons || []) terms.push(w.name, ...(w.rules || '').split(',').map(r => weaponTip(r,item.abilities).label));
    for (const a of [...(item.abilities || []), ...(item.options || [])]) terms.push(a.name, a.text);
    return clean(terms.filter(Boolean).join(' ')).includes(query);
  })]);
  if (!matches.some(([,items]) => items.length)) return <p>No matching entries.</p>;
  return matches.map(([label, items]) => !items.length ? null : (
    <section key={label}>
      <h4>{label} · {items.length}</h4>
      {items.map(item => (
        <details key={item.id} className="reader-entry">
          <summary>{item.name}</summary>
          {!item.weapons ? <div>{renderText(item.text, team.ploys)}</div> : <>
            <strong>APL {item.apl} · Move {item.move}″ · Save {item.save}+ · {item.wounds} wounds</strong>
            <div className="reader-keywords">{item.keywords}</div>
            {item.weapons.map(w => (
              <div className="reader-profile" key={w.id}>
                <b>{w.name}</b> · {w.type}
                <div>ATK {w.atk} · HIT {w.skill} · DMG {w.dmg}</div>
                <WeaponTags rules={w.rules} abilities={item.abilities} />
              </div>
            ))}
            {item.abilities.map((a, i) => (
              <details key={i} className="reader-entry">
                <summary>{a.name} {a.cost}</summary>
                {renderText(a.text, item.abilities)}
              </details>
            ))}
            <Options op={item} showKeywords={false} />
          </>}
        </details>
      ))}
    </section>
  ));
}

export default function TeamRulesReader({ team, url, filename, renderText, WeaponTags, Options }) {
  const [pages, setPages] = useState(null);
  const [mode, setMode] = useState(url ? 'pages' : 'text');
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState(false);
  const [position, setPosition] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [imageError, setImageError] = useState(false);
  const scroller = useRef(null);
  const path = url && url.replace(/rules\/[\w-]+\.pdf$/, 'rule-pages/' + team.id + '/');
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    fetch(path + 'index.json', { signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(index => {
        if (!index.pages?.length) throw Error();
        setPages(index.pages.map((page, i) => ({ ...page, n:i+1, search:clean(page.text) })));
      }).catch(() => {
        if (!controller.signal.aborted) { setFailed(true); setMode('text'); }
      });
    return () => controller.abort();
  }, [path]);

  const term = clean(query);
  const matches = pages?.filter(p => !term || p.search.includes(term)) || [];
  const page = matches[position];
  useEffect(() => {
    setImageError(false);
    scroller.current?.scrollTo(0, 0);
  }, [mode, position, query]);
  function switchMode(next) {
    setMode(next);
    setPosition(0);
    setZoom(1);
  }
  return <div className="team-reader">
    <div className="reader-row">
      {url && !failed && <button className="view-ok" aria-pressed={mode === 'pages'} onClick={() => switchMode('pages')}>Pages</button>}
      <button className="view-ok" aria-pressed={mode === 'text'} onClick={() => switchMode('text')}>Text</button>
      {url ? <a href={url} className="pdf-download-link view-ok" download={filename}><Download size={17} /> PDF</a>
        : <a href="https://ktdash.app/killteams/IMP-SFV" target="_blank" rel="noreferrer">KTDash ↗</a>}
    </div>
    <input type="search" className="inp view-ok" value={query} aria-label="Search team rules"
      placeholder={mode === 'pages' ? 'Find a page by word or phrase' : 'Find a weapon, ability or item'}
      onChange={e => { setQuery(e.target.value); setPosition(0); }} />
    {mode === 'pages' && page && <div className="reader-row">
      <button className="view-ok" aria-label="Previous page" disabled={!position} onClick={() => setPosition(position-1)}><ChevronLeft /></button>
      <select className="view-ok" aria-label="Go to page" value={position} onChange={e=>setPosition(Number(e.target.value))}>
        {matches.map((p,i) => <option key={p.n} value={i}>{term ? 'p. ' + p.n + ' · ' + (i+1) + '/' + matches.length : 'Page ' + p.n + ' / ' + pages.length}</option>)}
      </select>
      <button className="view-ok" aria-label="Next page" disabled={position === matches.length-1} onClick={() => setPosition(position+1)}><ChevronRight /></button>
      <button className="view-ok" aria-label="Zoom out" disabled={zoom===1} onClick={() => setZoom(zoom-.5)}><ZoomOut size={20}/></button>
      <button className="view-ok" aria-label="Zoom in" disabled={zoom===3} onClick={() => setZoom(zoom+.5)}><ZoomIn size={20}/></button>
    </div>}
    <div className="reader-scroll" ref={scroller}>
      {mode === 'text' ? <>
        {failed && <p>Page previews unavailable. You can still read the text or download the PDF.</p>}
        <div className="reader-credit">Current library · {team.name} · KTDash</div>
        <TextEntries team={team} query={term} renderText={renderText} WeaponTags={WeaponTags} Options={Options} />
      </> : !pages ? <p>Loading pages…</p> : !page ? <p>No pages found. Try a shorter phrase.</p>
        : imageError ? <p>Page unavailable. Try Text or download the PDF.</p>
        : <img key={page.file} src={path+page.file} alt={team.name + ' rules, page ' + page.n}
            onError={()=>setImageError(true)} style={{width:(zoom*100)+'%'}} />}
    </div>
  </div>;
}
