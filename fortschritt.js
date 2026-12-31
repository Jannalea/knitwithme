// Maschenplan – Zählen, Abhaken, Rückgängig. Reine Rechenlogik ohne Oberfläche.

const MAX_UNDO = 100;

export const alleSchritte = plan => plan.abschnitte.flatMap(a => a.schritte);

/** Wie wird dieser Schritt gezählt? */
export function zaehlung(s) {
  const offen = !!s.bisMass && !s.wiederholungen; // „bis 40 cm“: Ende steht nicht als Zahl fest
  const reihen = s.reihen || 1;
  const wdh = s.wiederholungen || 1;
  const gesamt = offen ? null : reihen * wdh;
  return {
    offen, reihen, wdh, gesamt,
    zaehler: offen || gesamt > 1,
    gewicht: s.reihen && !offen ? gesamt : 1, // Schritte ohne Reihen zählen wie eine Reihe
  };
}

export const leererFortschritt = plan => ({ aktuell: alleSchritte(plan)[0]?.id ?? null, stand: {} });

export function standVon(p, id) {
  return p.fortschritt.stand[id] || { n: 0, fertig: false };
}

/** An welcher Stelle bin ich gerade? n = Zahl der bereits fertigen Reihen */
export function position(s, n) {
  const z = zaehlung(s);
  const runde = z.offen && !s.reihen ? n + 1 : (n % z.reihen) + 1;
  const wiederholung = z.offen && !s.reihen ? 1 : Math.floor(n / z.reihen) + 1;
  return { reihe: runde, wiederholung };
}

/** Durchgehend gezählt, so wie man sie auf einer Liste abhaken würde: „Runde 8 von 12“ */
export function positionsText(s, n) {
  const z = zaehlung(s);
  if (z.offen) return `${einheitVon(s)} ${n + 1}`;
  return z.zaehler ? `${einheitVon(s)} ${n + 1} von ${z.gesamt}` : '';
}
export const einheitVon = s => (s.reihen || s.bisMass ? s.einheit || 'Reihe' : 'Wiederholung');

/** Stelle im Muster, falls es sich wiederholt: „Muster-Runde 2, 3. Mal von 5“ */
export function musterText(s, n) {
  const z = zaehlung(s), p = position(s, n);
  if (z.reihen < 2 || (!z.offen && z.wdh < 2)) return '';
  return `Muster-${s.einheit || 'Reihe'} ${p.reihe} von ${z.reihen}, ${p.wiederholung}. Mal${z.offen ? '' : ` von ${z.wdh}`}`;
}

/** Anweisungen für genau die Reihe, an der ich gerade bin */
export function detailsFuer(s, n) {
  const p = position(s, n);
  return (s.reihenDetails || []).filter(d => d.reihe === p.reihe && (!d.wiederholung || d.wiederholung === p.wiederholung));
}

export const ersterSatz = t => (/^.*?[.!?](?=\s+\p{Lu})/su.exec(t) || [t])[0];
const ohneZahlen = t => (t || '').replace(/\d+/g, '#');
function gleicherAblauf(d, e) {
  if (d === e) return true;
  if (d.kurz && e.kurz) return ohneZahlen(d.kurz) === ohneZahlen(e.kurz);
  // Ohne Kurzfassung nur kürzen, wenn der weggelassene Teil nichts Neues sagt
  const rest = x => x.text.slice(ersterSatz(x.text).length).replace(/\d+/g, z => (Number(z) === x.maschenDanach ? '#' : z));
  return ohneZahlen(d.text) === ohneZahlen(e.text) && rest(d) === rest(e);
}
/** Wurde diese Anweisung in diesem Schritt schon einmal erklärt? Dann reicht die Kurzfassung, sonst null. */
export function kurzfassung(s, n, d) {
  for (let i = 0; i < n; i++) {
    if (detailsFuer(s, i).some(e => gleicherAblauf(d, e))) return d.kurz || ersterSatz(d.text);
  }
  return null;
}

/** Die Maschenzahl steht schon extra da, der Satz „Danach sind es 64 Maschen.“ ist dann doppelt. */
export function ohneMaschensatz(text, maschen) {
  if (maschen === null || maschen === undefined) return text;
  const t = text.replace(new RegExp(`\\s*(Danach|Jetzt|Nun|Es)\\s+(sind es|sind|hast du|bleiben)\\s+(noch\\s+)?${maschen}\\s+Maschen?(\\s+(übrig|auf der Nadel|auf den Nadeln))?\\.`, 'i'), '').trim();
  return t || text;
}

/** Nächste Reihe mit eigener Anweisung nach der aktuellen: { n, details } oder null */
export function naechsteBesondere(s, n) {
  const z = zaehlung(s), ende = z.offen ? n + 1 + z.reihen : z.gesamt;
  for (let i = n + 1; i < ende; i++) { const details = detailsFuer(s, i); if (details.length) return { n: i, details }; }
  return null;
}

const KURZWORT = [[/\bMaschen?\b/g, 'M'], [/\brechts zusammen(ge)?strick(en|t)\b/gi, 're zus'], [/\blinks zusammen(ge)?strick(en|t)\b/gi, 'li zus'], [/\bzusammenstricken\b/gi, 'zus'], [/\brechts\b/g, 're'], [/\blinks\b/g, 'li'], [/,? dann /g, ', '], [/ stricken(?=\.?$)/g, '']];
/** Eine Zeile der Hakenliste in Stichworten: „9 M re, 2 M re zus … = 80 M“ */
export function stichworte(s, n, ohneZahl) {
  return detailsFuer(s, n).map(d => {
    const voll = ohneMaschensatz(d.text, d.maschenDanach), satz = d.kurz || ersterSatz(voll);
    let text = satz.replace(/\.$/, '');
    for (const [a, b] of KURZWORT) text = text.replace(a, b);
    if (!d.kurz && satz.length < voll.length) text += ' …';
    return Number.isInteger(d.maschenDanach) && !ohneZahl ? `${text} = ${d.maschenDanach} M` : text;
  }).join(' + ');
}

/** Höchstens `max` Teile: Die kleinsten benachbarten Teile werden zusammengelegt. Schritte und Fortschritt bleiben gleich. */
export function zusammenlegen(abschnitte, max = 8) {
  const l = abschnitte.map(a => ({ ...a, schritte: [...a.schritte] }));
  const gewicht = a => a.schritte.reduce((x, s) => x + zaehlung(s).gewicht, 0);
  while (l.length > max) {
    let k = 0;
    for (let i = 1; i < l.length - 1; i++) if (gewicht(l[i]) + gewicht(l[i + 1]) < gewicht(l[k]) + gewicht(l[k + 1])) k = i;
    const [a, b] = [l[k], l[k + 1]];
    l.splice(k, 2, { ...a, name: a.name === b.name ? a.name : `${a.name.replace(/ und /g, ', ')} und ${b.name}`, schritte: [...a.schritte, ...b.schritte] });
  }
  return l;
}
export const fertigeTeile = p => p.plan.abschnitte.filter(a => a.schritte.every(s => standVon(p, s.id).fertig));

function anteil(p, schritte) {
  let fertig = 0, summe = 0;
  for (const s of schritte) {
    const z = zaehlung(s), st = standVon(p, s.id);
    summe += z.gewicht;
    if (st.fertig) fertig += z.gewicht;
    else if (!z.offen) fertig += (Math.min(st.n, z.gesamt) / z.gesamt) * z.gewicht;
  }
  return { fertig, summe, prozent: summe ? Math.floor((fertig / summe) * 100 + 1e-9) : 0 };
}
export const gesamtStand = p => anteil(p, alleSchritte(p.plan));
export const abschnittStand = (p, abschnitt) => anteil(p, abschnitt.schritte);

// ---------- Maschenzahl nach jeder Reihe ----------

const WENIGER = /abnehm|abnahme|abgenommen|zusammen|(^|[^\p{L}])zus(?!\p{L})|abkett|(^|[^\p{L}])kette|überzieh|überzogen|überzug|still|k2tog|ssk/iu;
const MEHR = /zunehm|zunahme|zugenommen|umschl|anschlag|angeschlagen|(^|[^\p{L}])schlage|aufnehm|aufgenommen|auffass|aufgefasst|herausstrick|verdoppel|aufschling/iu;
const UNKLAR = /(^|[^\p{L}])(nimm|nehme)(?!\p{L})|aufteil|geteilt|teile|hilfsfaden|gegengleich|zweite[nrs]? (ärmel|socke|handschuh|vorderteil|teil|seite)|fallen lassen/iu;
const mehr = t => MEHR.test(t) || /\d\s*U(?!\p{L})/u.test(t);
const aendert = t => WENIGER.test(t) || mehr(t) || UNKLAR.test(t);

/** Maschenzahl vor und nach jeder Reihe einer Aufgabe: [vor Reihe 1, nach Reihe 1, …]. null = steht nicht fest, es wird nicht geraten. */
function verlauf(p, s, start) {
  const z = zaehlung(s), eigene = p.maschenstand?.[s.id] || {}, n = standVon(p, s.id).n;
  const ende = z.offen ? Math.max(n + 1, ...Object.keys(eigene).map(Number)) + 5 : z.gesamt;
  const m = Array(ende + 1).fill(null), wechsel = new Map();
  m[0] = start;
  for (let i = 1; i <= ende; i++) {
    const details = detailsFuer(s, i - 1), text = details.map(d => d.text).join(' ');
    const zahl = details.filter(d => Number.isInteger(d.maschenDanach) && (d.wiederholung || i <= z.reihen || !aendert(d.text))).at(-1);
    if (zahl) m[i] = zahl.maschenDanach;
    if (aendert(text)) wechsel.set(i, text);
  }
  if (!z.offen && Number.isInteger(s.maschenDanach)) m[ende] = s.maschenDanach;
  for (const [i, wert] of Object.entries(eigene)) if (i <= ende) m[i] = wert;
  // Ist nur allgemein von Zu- oder Abnahmen die Rede, kann es jede Reihe treffen.
  if (!wechsel.size && aendert([s.was, s.wie].join(' '))) for (let i = 1; i <= ende; i++) wechsel.set(i, '');

  if (z.offen && !wechsel.size && Number.isInteger(s.maschenDanach)) m[0] = s.maschenDanach;

  const fest = m.flatMap((x, i) => (x === null ? [] : [i]));
  for (let i = fest[0] - 1; i >= 0 && !wechsel.has(i + 1); i--) m[i] = m[i + 1];
  fest.forEach((a, k) => {
    const b = fest[k + 1] ?? null, stellen = [...wechsel.keys()].filter(i => i > a && i <= (b ?? ende)), texte = new Set(stellen.map(i => wechsel.get(i)));
    if (b !== null && !stellen.length && m[a] !== m[b]) return; // Widerspruch: lieber nichts zeigen
    const je = b !== null && stellen.length ? (m[b] - m[a]) / stellen.length : null, [t] = texte;
    const gleich = Number.isInteger(je) && texte.size === 1 && t && !UNKLAR.test(t) && !(je > 0 && !mehr(t)) && !(je < 0 && !WENIGER.test(t));
    for (let i = a + 1; i < (b ?? ende + 1); i++) {
      if (!wechsel.has(i)) m[i] = m[i - 1]; else if (gleich) m[i] = m[i - 1] + je; else break;
      if (m[i] === null) break;
    }
    if (b !== null) for (let i = b - 1; i > a && m[i] === null && !wechsel.has(i + 1); i--) m[i] = m[i + 1];
  });
  return m;
}
/** Verlauf für eine Aufgabe. Den Anfang liefert die Aufgabe davor, aber nur innerhalb eines Teils. */
export function maschenverlauf(p, s) {
  let start = null;
  for (const x of p.plan.abschnitte.find(a => a.schritte.includes(s)).schritte) {
    const m = verlauf(p, x, start);
    if (x === s) return m;
    const z = zaehlung(x);
    // Bei „bis 40 cm“ zählt der Stand am Ende. Gibt die Aufgabe eine Zahl an, gilt die.
    start = z.offen ? (Number.isInteger(x.maschenDanach) ? x.maschenDanach : m[standVon(p, x.id).n] ?? null) : m[z.gesamt];
  }
  return [];
}

/** „14 Reihen“, „1 Runde“ */
export const reihenText = (s, n) => { const e = einheitVon(s); return `${n} ${e}${n === 1 ? '' : e === 'Wiederholung' ? 'en' : 'n'}`; };

const wortstamm = w => w.toLowerCase().replace(/teil(s|e|en)?$/, '').replace(/(es|en|er|em|e|s|n)$/, '');
const woerter = t => (t.match(/\p{L}{4,}/gu) || []);
/** Verweist die Aufgabe auf ein anderes Teil („so viele Reihen wie beim Rückenteil“)? Dann die dort gezählten Reihen. */
export function zumVergleich(p, s) {
  const text = [s.was, s.wie, s.original, s.bisMass].filter(Boolean).join(' ');
  if (!/(^|[^\p{L}])(wie|gleich\p{L}*|(genau|eben)?so ?viele|dieselben?)(?!\p{L})/iu.test(text)) return [];
  const im = new Set(woerter(text).map(wortstamm)), alle = p.plan.abschnitte, hier = alle.findIndex(a => a.schritte.includes(s));
  const namen = a => a.name.split(/,| und /).map(woerter).filter(w => w.length);
  const andere = alle.filter((a, i) => i !== hier);
  let treffer = andere.filter(a => namen(a).some(w => w.every(x => im.has(wortstamm(x)))));
  if (!treffer.length) treffer = alle.slice(0, Math.max(0, hier)).filter(a => namen(a).some(w => w.length > 1 && im.has(wortstamm(w.at(-1)))));
  return treffer.map(a => ({ name: a.name, zeilen: a.schritte.filter(x => zaehlung(x).zaehler && (standVon(p, x.id).fertig || standVon(p, x.id).n > 0)).map(x => {
    const st = standVon(p, x.id);
    return { titel: x.titel, text: st.n ? reihenText(x, st.n) + (st.fertig ? '' : ' bisher') : 'nicht mitgezählt' };
  }) })).filter(t => t.zeilen.length);
}

/** Wird hier nach einem Chart gestrickt? Claude kennzeichnet das nicht immer, deshalb zählen auch Stichworte. */
export const istMuster = s => s.strickschrift || /strickschrift|diagramm|(^|\P{L})charts?(?!\p{L})|farbmuster|zählmuster|einstrick|colou?r ?work|motiv|jacquard|fair.?isle|norweger/iu.test([s.titel, s.was, s.wie, s.original].filter(Boolean).join(' '));

/** Markierter Chart für diese Aufgabe. Läuft er über mehrere Aufgaben eines Teils, geht es nach der vorigen Aufgabe weiter. */
export function chartFuer(p, s) {
  const alle = p.schriften || {};
  if (alle[s.id]) return alle[s.id];
  const teil = p.plan.abschnitte.find(a => a.schritte.includes(s)).schritte;
  let reihen = 0;
  for (let i = teil.indexOf(s) - 1; i >= 0; i--) {
    reihen += zaehlung(teil[i]).gesamt ?? standVon(p, teil[i].id).n;
    const v = alle[teil[i].id];
    if (!v) continue;
    const versatz = (v.versatz || 0) + reihen;
    return versatz < v.reihen ? { ...v, versatz, setzt: false } : null; // sonst ist der Chart schon zu Ende
  }
  return null;
}

/** Die Aufgabe bekommt so viele Reihen wie die Strickschrift, damit man sie einzeln abhaken kann. */
export const ohneReihen = s => !s.bisMass && !s.reihen && istMuster(s);
export function reihenAusStrickschrift(p, s, reihen, musterreihe) {
  const n = standVon(p, s.id).n, durch = s.wiederholungen ? (s.reihen ? Math.floor(n / s.reihen) : n) : 0;
  s.reihen = reihen;
  p.fortschritt.stand[s.id] = { n: durch * reihen + musterreihe - 1, fertig: false };
  abgleichen(p);
}

// ---------- Änderungen (jede lässt sich rückgängig machen) ----------

function aendern(p, fn) {
  const vorher = JSON.stringify(p.fortschritt);
  fn(p.fortschritt);
  if (JSON.stringify(p.fortschritt) === vorher) return false;
  p.undo.push(vorher);
  if (p.undo.length > MAX_UNDO) p.undo.shift();
  return true;
}

function weiterNach(p, f, id) {
  const alle = alleSchritte(p.plan);
  const i = alle.findIndex(s => s.id === id);
  const offen = s => !f.stand[s.id]?.fertig;
  f.aktuell = (alle.slice(i + 1).find(offen) || alle.find(offen))?.id ?? null;
}

export const aktuellerSchritt = p => alleSchritte(p.plan).find(s => s.id === p.fortschritt.aktuell) || null;

export function abhaken(p, id) {
  const s = alleSchritte(p.plan).find(x => x.id === id);
  return aendern(p, f => {
    const z = zaehlung(s);
    const zeit = Date.now();
    f.stand[id] = { n: z.offen ? standVon(p, id).n : z.gesamt, fertig: true, zeit };
    f.zuletzt = { zeit, id, n: z.zaehler && !z.offen ? z.gesamt : null };
    weiterNach(p, f, id);
  });
}

export function plus(p) {
  const s = aktuellerSchritt(p);
  if (!s) return false;
  const z = zaehlung(s), n = standVon(p, s.id).n + 1;
  if (!z.offen && n >= z.gesamt) return abhaken(p, s.id);
  return aendern(p, f => { f.stand[s.id] = { n, fertig: false }; f.zuletzt = { zeit: Date.now(), id: s.id, n }; });
}

/** Was wurde zuletzt abgehakt? { zeit, text } oder null */
export function zuletztAbgehakt(p) {
  const l = p.fortschritt.zuletzt, s = l && alleSchritte(p.plan).find(x => x.id === l.id);
  if (!s) return null;
  if (!l.n) return { zeit: l.zeit, text: s.titel };
  return { zeit: l.zeit, text: positionsText(s, l.n - 1).replace(/ von \d+$/, '') || s.titel, maschen: maschenverlauf(p, s)[l.n] ?? null };
}

/** Alle Reihen bis einschließlich k abhaken, auch vergessene */
export function bisAbhaken(p, k) {
  const s = aktuellerSchritt(p), z = zaehlung(s);
  if (!z.offen && k >= z.gesamt) return abhaken(p, s.id);
  return aendern(p, f => { f.stand[s.id] = { n: k, fertig: false }; f.zuletzt = { zeit: Date.now(), id: s.id, n: k }; });
}

/** n = Zahl der fertigen Reihen in diesem Schritt */
export function stelleSetzen(p, id, n) {
  const s = alleSchritte(p.plan).find(x => x.id === id), z = zaehlung(s);
  const neu = Math.max(0, z.offen ? n : Math.min(n, z.gesamt - 1));
  return aendern(p, f => { f.stand[id] = { n: neu, fertig: false }; f.aktuell = id; });
}

/** Zu einem Schritt springen. War er schon erledigt, wird er wieder geöffnet. */
export function springeZu(p, id) {
  const s = alleSchritte(p.plan).find(x => x.id === id), z = zaehlung(s);
  return aendern(p, f => {
    const st = standVon(p, id);
    if (st.fertig) f.stand[id] = { n: z.offen ? st.n : z.gesamt - 1, fertig: false };
    f.aktuell = id;
  });
}

/** Alles vor diesem Schritt als erledigt markieren und hier weitermachen */
export function allesDavorErledigt(p, id) {
  const alle = alleSchritte(p.plan), i = alle.findIndex(s => s.id === id);
  return aendern(p, f => {
    alle.slice(0, i).forEach(s => { f.stand[s.id] = { n: zaehlung(s).gesamt ?? standVon(p, s.id).n, fertig: true }; });
    if (standVon(p, id).fertig) f.stand[id] = { n: Math.max(0, (zaehlung(alle[i]).gesamt ?? 1) - 1), fertig: false };
    f.aktuell = id;
  });
}

export function rueckgaengig(p) {
  if (!p.undo.length) return false;
  p.fortschritt = JSON.parse(p.undo.pop());
  abgleichen(p);
  return true;
}

/** Nach Korrekturen am Plan: Der Fortschritt muss weiterhin zu den Schritten passen. */
export function abgleichen(p) {
  const alle = alleSchritte(p.plan), f = p.fortschritt;
  const stand = {};
  for (const s of alle) {
    const st = f.stand[s.id], z = zaehlung(s);
    if (!st) continue;
    if (st.fertig) stand[s.id] = { ...st, n: z.offen ? st.n : z.gesamt };
    else stand[s.id] = { n: z.offen ? st.n : Math.min(st.n, z.gesamt - 1), fertig: false };
  }
  f.stand = stand;
  if (!alle.some(s => s.id === f.aktuell && !stand[s.id]?.fertig)) f.aktuell = alle.find(s => !stand[s.id]?.fertig)?.id ?? null;
}
