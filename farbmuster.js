// Knit with me – Farbmuster (Colorwork): Farbfolgen aus Text lesen und als Kästchen vorbereiten. Reine Logik ohne Oberfläche.
import { WOLLE, farbwort, garnfarbe } from './zeichnung.js';
import { detailsFuer, ohneMaschensatz, zaehlung, reihenAusStrickschrift } from './fortschritt.js';

const Z = '(MC|HF|CC\\d?|KF\\d?|[A-H])(?![\\p{L}\\d])';
const TEIL = new RegExp(`^(?:(\\d+|[Ee]ine?)\\s*x?\\s*)(?:(?:M|Maschen?)(?=\\s))?\\s*(?:re|rechts?)?\\s*(?:stricken)?\\s*(?:in|mit)?\\s*(?:Farbe\\s*)?${Z}(?:\\s+stricken)?$`, 'u');
const EINFARBIG = new RegExp(`^(?:Stricke\\s+)?(?:(?:[Aa]lle\\s+(?:M|Maschen)|(?:\\d+|[Ee]ine)\\s+(?:Runden?|Reihen?|Rd|R))\\s+)?(?:glatt\\s+)?(?:(?:re|rechts)\\s+)?(?:stricken\\s+)?(?:nur\\s+)?(?:in|mit)\\s+(?:Farbe\\s+)?${Z}(?:\\s+stricken)?$`, 'u');

/** „Wiederhole: 1 Masche in A, 3 Maschen in B.“ → [{ n: 1, farbe: 'A' }, { n: 3, farbe: 'B' }]. Bleibt irgendein Wort übrig, null. */
export function liesFolge(text) {
  const t = (text || '').replace(/[*.()[\]]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^((stets|immer|fortlaufend) )*(wiederhole|wiederholen|rapport)( (stets|immer|fortlaufend))*\s*:?\s*/i, '')
    .replace(/[,;:]?\s*((im wechsel|stets|immer|fortlaufend|das|dies|bis zum ende( der (runde|reihe))?|wiederholen|wdh)\s*)+$/i, '').trim();
  const einfarbig = EINFARBIG.exec(t);
  if (einfarbig) return [{ n: 1, farbe: einfarbig[1] }];
  const folge = [];
  for (const stueck of t.split(/\s*(?:[,;+]|\bund\b|\bdann\b)\s*/).filter(Boolean)) {
    const m = TEIL.exec(stueck), n = m && (/^\d/.test(m[1]) ? Number(m[1]) : 1);
    if (!n || n > 200) return null;
    if (folge.at(-1)?.farbe === m[2]) folge.at(-1).n += n; else folge.push({ n, farbe: m[2] });
  }
  return folge.length ? folge : null;
}
export const laenge = folge => folge.reduce((x, f) => x + f.n, 0);
export const folgeText = folge => (folge.length === 1 ? `Alles in ${folge[0].farbe}` : folge.map(f => `${f.n} ${f.farbe}`).join(', '));

/** Farbfolge der Reihe n: { folge, details: Anweisungen, die nicht schon in den Kästchen stecken } oder null */
export function farbreihe(s, n) {
  const details = detailsFuer(s, n);
  for (const d of details) {
    const voll = liesFolge(ohneMaschensatz(d.text, d.maschenDanach)), folge = voll || liesFolge(d.kurz);
    if (folge) return { folge, details: details.filter(x => x !== d || !voll), maschen: voll ? d.maschenDanach : null };
  }
  const alle = !s.reihenDetails.length && liesFolge(s.was);
  return alle && alle.length === 1 ? { folge: alle, details: [], maschen: null } : null;
}

const ggt = (a, b) => (b ? ggt(b, a % b) : a);
/** Alle Farbreihen einer Aufgabe und eine gemeinsame Breite, damit die Kästchen untereinander passen. null ohne Farbmuster. */
export function farbmuster(s) {
  const reihen = [];
  for (let i = 0; i < Math.min(300, s.reihen || 1); i++) reihen.push(farbreihe(s, i)?.folge || null);
  const da = reihen.filter(Boolean);
  if (!da.length) return null;
  const kgv = da.map(laenge).reduce((a, b) => Math.min(1e6, a * b / ggt(a, b)), 1);
  const breite = kgv <= 48 ? kgv * Math.max(1, Math.ceil(12 / kgv)) : Math.min(48, Math.max(...da.map(laenge)));
  return { reihen, breite, zeichen: [...new Set(da.flat().map(f => f.farbe))].sort() };
}
export const kaestchen = (folge, breite) => { const e = folge.flatMap(f => Array(f.n).fill(f.farbe)); return Array.from({ length: breite }, (_, i) => e[i % e.length]); };

/** Geht es in der Aufgabe um Farben (und nicht um Zopf- oder Lochmuster)? */
export const istFarbaufgabe = s => /farbmuster|colou?r ?work|motiv|jacquard|fair.?isle|norweger|einstrick|farben [A-H](?!\p{L})/iu.test([s.titel, s.was, s.wie, s.original].filter(Boolean).join(' '));

const ERSATZ = ['#ece0c8', '#d9a02f', '#3f7f8c', '#6f8a4e', '#8a5f3f', '#d989a5', '#34313a', '#8468ab'];
/** Farbe zu jedem Buchstaben: selbst gewählt, sonst aus dem Material („Farbe B: Creme“), sonst eine gut unterscheidbare */
export function farbenFuer(p, zeichen) {
  const material = p.plan.material.map(e => e.text), ergebnis = {}, benutzt = new Set();
  for (const z of zeichen) {
    let f = p.musterfarben?.[z] || null;
    if (!f) for (const t of material) {
      const m = new RegExp(`(?:Farbe\\s*${z}(?![\\p{L}\\d])|(?:^|[^\\p{L}\\d])${z}\\s*[:=(–-])`, 'u').exec(t);
      if (m) f = farbwort(t.slice(m.index + m[0].length).split(/Farbe\s*[A-H](?!\p{L})|[^\p{L}\d][A-H]\s*[:=(]/u)[0]);
      if (f) break;
    }
    if (f && benutzt.has(f) && !p.musterfarben?.[z]) f = null;
    if (!f && (z === 'A' || z === 'MC' || z === 'HF') && !benutzt.has(garnfarbe(p))) f = garnfarbe(p);
    f ||= ERSATZ.find(x => !benutzt.has(x)) || WOLLE[7][1];
    benutzt.add(f);
    ergebnis[z] = f;
  }
  return ergebnis;
}

// ----- Farbmuster abschreiben lassen oder selbst eintippen -----

export const alsText = s => { const m = farbmuster(s); return m ? m.reihen.map((f, i) => (f ? `${i + 1}: ${f.map(x => `${x.n} ${x.farbe}`).join(', ')}` : '')).filter(Boolean).join('\n') : ''; };

/** Liest „#1“ und „3: 1 A, 2 B“. aufgaben = Liste der Aufgaben in derselben Reihenfolge wie im Prompt. */
export function liesFarbmuster(text, aufgaben) {
  const fehler = [], hinweise = [], neu = aufgaben.map(() => new Map());
  let k = aufgaben.length === 1 ? 0 : -1;
  const wo = () => (aufgaben.length > 1 && k >= 0 ? `„${aufgaben[k].titel}“, ` : '');
  for (const roh of text.split('\n')) {
    const z = roh.replace(/\*\*/g, '').trim(), kopf = /^#+\s*(\d+)/.exec(z), m = /^(?:(?:Runde|Reihe|Rd|R)\.?\s*)?(\d+)\s*[:.)]\s*(.+)$/i.exec(z);
    if (kopf) { k = Number(kopf[1]) - 1; if (!aufgaben[k]) { fehler.push(`Eine Aufgabe #${k + 1} gibt es nicht.`); k = -2; } continue; }
    if (!m) continue; // Sätze drumherum stören nicht
    if (k === -1) { fehler.push('Es fehlt die Zeile mit der Aufgabe, zum Beispiel „#1“.'); k = -2; }
    if (k < 0) continue;
    const s = aufgaben[k], nr = Number(m[1]), folge = liesFolge(m[2]);
    if (m[2].includes('?')) hinweise.push(`${wo()}Reihe ${nr}: nicht sicher erkannt, bleibt offen.`);
    else if (!folge) fehler.push(`${wo()}Reihe ${nr}: „${m[2].slice(0, 40)}“ verstehe ich nicht. Schreibe zum Beispiel „1 A, 3 B“.`);
    else if (nr < 1 || nr > (s.reihen || (s.bisMass ? 0 : 300))) fehler.push(s.reihen ? `${wo()}Reihe ${nr} gibt es nicht, die Aufgabe hat nur ${s.reihen}.` : `${wo()}Trage zuerst unter „Diese Aufgabe ändern“ ein, wie viele Reihen das Muster hat.`);
    else neu[k].set(nr, folge);
  }
  neu.forEach((m, i) => {
    const max = Math.max(0, ...[...m.values()].map(laenge));
    for (const [nr, f] of m) if (max % laenge(f)) hinweise.push(`${aufgaben.length > 1 ? `„${aufgaben[i].titel}“, ` : ''}Reihe ${nr} hat ${laenge(f)} Maschen, andere haben ${max}. Bitte prüfen.`);
  });
  if (!fehler.length && !neu.some(m => m.size)) fehler.push('Ich finde keine Farbreihen. Eine Zeile sieht so aus: „1: 1 A, 3 B“.');
  return { fehler: [...new Set(fehler)], hinweise, neu };
}

/** Trägt die Farbreihen ein. Andere Anweisungen und der Fortschritt bleiben. */
export function setzeFarbmuster(p, s, reihen) {
  if (!reihen.size) return;
  if (!s.reihen) reihenAusStrickschrift(p, s, Math.max(...reihen.keys()), 1);
  for (const [nr, folge] of reihen) {
    const rein = d => d.reihe === nr && !d.wiederholung && (liesFolge(ohneMaschensatz(d.text, d.maschenDanach)) || (d.kurz && liesFolge(d.kurz)));
    const alt = s.reihenDetails.find(rein), kurz = folge.map(f => `${f.n} ${f.farbe}`).join(', ');
    // Steht im alten Text mehr als die Farbfolge, bleibt er stehen und nur die Kurzform ändert sich.
    if (alt && !liesFolge(ohneMaschensatz(alt.text, alt.maschenDanach))) { alt.kurz = kurz; continue; }
    s.reihenDetails = [{ reihe: nr, wiederholung: null, gleichzeitig: false, maschenDanach: null, ...alt, text: `Wiederhole: ${kurz}.`, kurz }, ...s.reihenDetails.filter(d => d !== alt)];
  }
  s.reihenDetails.sort((a, b) => a.reihe - b.reihe);
}

export function abschreibePrompt(p, aufgaben) {
  return [
    'Bitte schreibe mir ein Farbmuster (Colorwork-Chart) aus einer Strickanleitung ab. Die Anleitung oder ein Foto des Charts hänge ich an diese Nachricht an. Fehlt der Anhang, frag mich danach.',
    `Projekt: ${p.name}${p.plan.groesse ? `, Größe ${p.plan.groesse}` : ''}`,
    p.plan.material.length && `Material:\n${p.plan.material.map(e => '- ' + e.text).join('\n')}`,
    'Diese Aufgaben brauche ich:\n' + aufgaben.map((s, i) => `#${i + 1} ${s.titel}${s.reihen ? ` (${s.reihen} ${s.einheit || 'Reihe'}n)` : ''}\n${s.was}${s.original ? `\nOriginal: ${s.original}` : ''}`).join('\n\n'),
    `Antworte nur mit einem Code-Block in genau dieser Form, ohne Erklärungen:
#1
1: 1 A, 1 B, 2 A
2: 3 B, 1 A
#2
1: 4 A

Regeln:
- Vor jeder Aufgabe steht ihre Nummer mit #. Danach kommt eine Zeile je Reihe. Reihe 1 ist die erste Reihe dieser Aufgabe, nicht des ganzen Charts.
- Schreibe die Maschen in der Reihenfolge, in der sie gestrickt werden: Runden und Hinreihen im Chart von rechts nach links, Rückreihen von links nach rechts. Charts beginnen normalerweise unten.
- Schreibe nur einen Rapport auf, also das Stück, das sich wiederholt. Benutze für die Farben die Buchstaben der Anleitung, sonst A, B, C.
- Zähle jede Zeile nach: Die Maschen müssen zusammen so viele sein, wie der Rapport in dieser Reihe breit ist.
- Rate nicht. Kannst du eine Reihe nicht sicher erkennen, schreibe zum Beispiel „5: ?“.`,
  ].filter(Boolean).join('\n\n');
}
