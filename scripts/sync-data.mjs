#!/usr/bin/env node
// Scarica i dati pubblici dal sito attuale (umbriacoppadeiclub.it) e genera data/cdc-data.js,
// che il prototipo carica prima del suo script principale.
// Uso: node scripts/sync-data.mjs   (Node 18+, nessuna dipendenza)

import { writeFile, mkdir, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://umbriacoppadeiclub.it';
const OUT = join(ROOT, 'data', 'cdc-data.js');
const LOGO_DIR = join(ROOT, 'assets', 'logos');

async function getJSON(path) {
  const res = await fetch(BASE + '/api' + path, { headers: { 'User-Agent': 'cdc-prototype-sync/1.0', Accept: 'application/json' } });
  if (!res.ok) throw new Error(`GET /api${path} → HTTP ${res.status}`);
  return res.json();
}
async function getOptional(path, fallback) {
  try { return await getJSON(path); } catch (e) { console.warn('! ' + e.message + ' (sezione saltata)'); return fallback; }
}
const exists = p => access(p).then(() => true, () => false);
const abs = p => (p ? (/^https?:/.test(p) ? p : BASE + p) : null);
const SERIE = { gold: 'G', silver: 'S' };

// "Bastia Umbra (PG), Via Francesco Giontella SNC" → città + indirizzo
function splitVenue(v) {
  const s = String(v || '').trim();
  const i = s.indexOf(',');
  const city = (i < 0 ? s : s.slice(0, i)).trim();
  const address = (i < 0 ? '' : s.slice(i + 1)).replace(/\bsnc\b/gi, '').replace(/\s{2,}/g, ' ').trim();
  return { city, address };
}

async function ensureLogo(remote) {
  if (!remote) return null;
  const file = remote.split('/').pop();
  const local = join(LOGO_DIR, file);
  if (!(await exists(local))) {
    const res = await fetch(abs(remote));
    if (!res.ok) { console.warn(`! logo ${remote} → HTTP ${res.status}`); return null; }
    await writeFile(local, Buffer.from(await res.arrayBuffer()));
    console.log('+ nuovo logo ' + file);
  }
  return 'assets/logos/' + file;
}

function cleanPress(p) {
  const url = String(p.url || '').trim().split(/\s+/)[0];
  let title = String(p.title || '').trim();
  const dup = title.split(/\s+--\s+/);
  if (dup.length === 2 && dup[0].trim() === dup[1].trim()) title = dup[0].trim();
  const o = String(p.outlet || '').toLowerCase().replace(/\s+/g, '');
  const outlet = o.includes('ternitoday') ? 'TerniToday' : o.includes('perugiatoday') ? 'PerugiaToday' : String(p.outlet || '').trim();
  return { outlet, title, url, date: p.date || null };
}

async function main() {
  const [leagues, clubsRaw] = await Promise.all([getJSON('/leagues'), getJSON('/clubs')]);
  const [press, penalties, provv, video] = await Promise.all([
    getOptional('/press', []), getOptional('/penalties', []), getOptional('/provvedimenti', []), getOptional('/youtube/latest', null)
  ]);

  await mkdir(LOGO_DIR, { recursive: true });

  const clubs = [];
  for (const c of clubsRaw) {
    if (c.hidden || !c.name || !(c.teams || []).length) continue;
    const photos = new Map((c.team_photos || []).filter(p => !p.giornata).map(p => [p.team, abs(p.photo)]));
    const sheets = new Map((c.team_sheets || []).map(s => [s.team, abs(s.file)]));
    const venues = new Map((c.team_venues || []).map(v => [v.team, v.venue]));
    clubs.push({
      slug: c.slug, name: c.name, ...splitVenue(c.venue), logo: await ensureLogo(c.logo),
      teams: c.teams.map(t => ({
        name: t.name, serie: SERIE[t.league], girone: t.girone,
        ...(venues.has(t.name) ? { venue: splitVenue(venues.get(t.name)) } : {}),
        ...(photos.has(t.name) ? { photo: photos.get(t.name) } : {}),
        ...(sheets.has(t.name) ? { sheet: sheets.get(t.name) } : {})
      }))
    });
  }

  const gironi = {};
  for (const [lg, s] of Object.entries(SERIE)) {
    for (const g of (leagues[lg] && leagues[lg].gironi) || []) {
      gironi[s + '-' + g.name] = {
        teams: g.teams,
        rounds: g.rounds.map(r => ({
          n: r.n, label: r.label, bye: r.bye || null,
          // solo i campi pubblici utili (niente updated_by / email degli admin)
          matches: r.matches.map(m => ({
            h: m.home, a: m.away, date: m.date, time: m.time || null,
            hs: m.played ? m.home_sets : null, as: m.played ? m.away_sets : null,
            played: !!m.played, postponed: !!m.postponed, recovery: m.recovery_date || null
          }))
        }))
      };
    }
  }
  if (!Object.keys(gironi).length) throw new Error('Nessun girone ricevuto: file non aggiornato');

  const data = {
    updatedAt: new Date().toISOString(),
    source: BASE,
    clubs,
    gironi,
    penalties: penalties.map(p => ({ gid: SERIE[p.league] + '-' + p.girone, team: p.team, points: p.points, note: String(p.note || '').trim(), date: (p.created_at || '').slice(0, 10) })),
    press: press.map(cleanPress).filter(p => p.url).sort((a, b) => String(b.date).localeCompare(String(a.date))),
    provvedimenti: provv.map(p => ({ title: String(p.title || '').trim(), date: (p.created_at || '').slice(0, 10), url: `${BASE}/api/provvedimenti/${p.id}/pdf` })),
    video: video && video.url ? { title: video.title, url: video.url, thumb: video.thumbnail, date: video.published } : null
  };

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, '/* Generato da scripts/sync-data.mjs — non modificare a mano */\nwindow.CDC_DATA = ' + JSON.stringify(data, null, 1) + ';\n');
  const nMatches = Object.values(gironi).flatMap(g => g.rounds.flatMap(r => r.matches));
  console.log(`✓ ${clubs.length} circoli, ${clubs.reduce((n, c) => n + c.teams.length, 0)} squadre, ${Object.keys(gironi).length} gironi, ` +
    `${nMatches.filter(m => m.played).length}/${nMatches.length} incontri giocati, ${data.press.length} articoli → data/cdc-data.js`);
}

main().catch(e => { console.error('✗ Sincronizzazione fallita: ' + e.message); process.exit(1); });
