// Maschenplan – Original anzeigen: Text, Fotos und PDF-Seiten, zoombar, auch offline.
import { holeDatei } from './daten.js';

let pdfjs = null;
async function ladePdfjs() {
  if (!pdfjs) {
    pdfjs = await import('./pdf.min.js');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.js', import.meta.url).href;
  }
  return pdfjs;
}

export async function oeffnePdf(daten) {
  const lib = await ladePdfjs();
  // Kopie übergeben, weil der Hintergrund-Prozess die Daten übernimmt
  return lib.getDocument({ data: new Uint8Array(daten.slice(0)), isEvalSupported: false }).promise;
}

/** Text aller Seiten eines PDFs. Bei eingescannten Seiten ist er leer. */
export async function textAusPdf(daten) {
  const pdf = await oeffnePdf(daten);
  try {
    const seiten = [];
    for (let nr = 1; nr <= pdf.numPages; nr++) {
      const inhalt = await (await pdf.getPage(nr)).getTextContent();
      seiten.push(inhalt.items.map(t => (t.str || '') + (t.hasEOL ? '\n' : '')).join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
    }
    return seiten;
  } finally { pdf.destroy(); }
}

/** Sucht in einem PDF nach echten Fotos (keine Logos, Textscans oder Strickschriften). Das beste zuerst. */
export async function fotosAusPdf(daten) {
  const lib = await ladePdfjs();
  const pdf = await oeffnePdf(daten);
  const funde = [], gesehen = new Set();
  try {
    for (let nr = 1; nr <= Math.min(pdf.numPages, 10); nr++) {
      const seite = await pdf.getPage(nr);
      const ops = await seite.getOperatorList();
      for (let i = 0; i < ops.fnArray.length; i++) {
        if (ops.fnArray[i] !== lib.OPS.paintImageXObject) continue;
        const id = ops.argsArray[i][0];
        const kennung = id.startsWith('g_') ? id : nr + id;
        if (gesehen.has(kennung)) continue;
        gesehen.add(kennung);
        const bild = await new Promise(ok => {
          const warte = setTimeout(() => ok(null), 5000);
          (id.startsWith('g_') ? seite.commonObjs : seite.objs).get(id, b => { clearTimeout(warte); ok(b); });
        });
        const c = bild && alsLeinwand(bild);
        if (c && istFoto(c)) funde.push({ c, punkte: c.width * c.height * (nr === 1 ? 2 : 1) });
      }
      seite.cleanup();
      funde.sort((a, b) => b.punkte - a.punkte);
      funde.splice(6);
    }
    const blobs = [];
    for (const f of funde) blobs.push(await new Promise(ok => f.c.toBlob(ok, 'image/jpeg', 0.88)));
    return blobs.filter(Boolean);
  } finally { pdf.destroy(); }
}

function alsLeinwand({ width: w, height: h, bitmap, data, kind }) {
  if (Math.min(w, h) < 180 || Math.max(w, h) / Math.min(w, h) > 2.6) return null; // Logo, Linie oder Streifen
  let quelle = bitmap;
  if (!quelle) {
    if (!data || (kind !== 2 && kind !== 3)) return null; // 1-Bit-Bilder sind keine Fotos
    const roh = new ImageData(w, h);
    if (kind === 3) roh.data.set(data.subarray(0, w * h * 4));
    else for (let i = 0, j = 0; j < w * h * 4; i += 3, j += 4) { roh.data[j] = data[i]; roh.data[j + 1] = data[i + 1]; roh.data[j + 2] = data[i + 2]; roh.data[j + 3] = 255; }
    quelle = document.createElement('canvas');
    quelle.width = w; quelle.height = h;
    quelle.getContext('2d').putImageData(roh, 0, 0);
  }
  const f = Math.min(1, 900 / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * f); c.height = Math.round(h * f);
  const z = c.getContext('2d');
  z.fillStyle = '#fff'; z.fillRect(0, 0, c.width, c.height);
  z.drawImage(quelle, 0, 0, c.width, c.height);
  return c;
}

/** Fotos haben viele Farbtöne und wenig reines Weiß. Text und Strickschriften nicht. */
function istFoto(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const toene = new Map();
  let weiss = 0, n = 0;
  const schritt = Math.max(1, Math.floor(c.width * c.height / 4000));
  for (let i = 0; i < c.width * c.height; i += schritt) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    n++;
    if (r > 238 && g > 238 && b > 238) weiss++;
    const t = (r >> 4) << 8 | (g >> 4) << 4 | b >> 4;
    toene.set(t, (toene.get(t) || 0) + 1);
  }
  // Nur Töne zählen, die mehrfach vorkommen; Kantenglättung von Schrift erzeugt einzelne Ausreißer
  const viele = [...toene.values()].filter(x => x >= 3).length;
  return weiss / n < 0.75 && viele >= 14;
}

const el = (tag, klasse, text) => {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text) e.textContent = text;
  return e;
};

/** Zeigt alle Originale eines Projekts. seite = Nummer der Seite, zu der gesprungen wird.
 *  mit = Chart mitlesen: { chart(), reihen, setztReihen(), n(), text(), anweisung(), haken(), zurueck(), weiter(), merke(v), speichern(v, musterreihe) } */
export async function zeigeOriginal(projekt, seite, mit) {
  const dialog = el('dialog', 'original');
  const kopf = el('div', 'original-kopf');
  const titel = el('h2', '', mit ? 'Chart' : 'Original');
  const knopf = (text, name, fn) => {
    const b = el('button', 'knopf rund', text);
    b.type = 'button'; b.setAttribute('aria-label', name); b.onclick = fn;
    return b;
  };
  const prozent = el('span', 'original-prozent', '100 %');
  const flaeche = el('div', 'original-flaeche');
  flaeche.tabIndex = 0;
  const inhalt = el('div', 'original-inhalt');
  flaeche.append(inhalt);
  kopf.append(titel, knopf('−', 'Verkleinern', () => zoomen(zoom / 1.4)), prozent, knopf('+', 'Vergrößern', () => zoomen(zoom * 1.4)), knopf('✕', 'Schließen', () => dialog.close()));
  const fuss = el('div', 'schrift-leiste');
  dialog.append(kopf, flaeche);
  if (mit) dialog.append(fuss);
  document.body.append(dialog);

  const urls = [], pdfs = [];
  let zoom = 1, warte = null, offen = true;
  const beobachter = new IntersectionObserver(liste => liste.forEach(e => {
    e.target.sichtbar = e.isIntersecting;
    if (e.isIntersecting) e.target.male?.(); else e.target.leere?.();
  }), { root: flaeche, rootMargin: '600px' });

  function zoomen(neu, x = flaeche.clientWidth / 2, y = flaeche.clientHeight / 2) {
    neu = Math.min(6, Math.max(1, neu));
    const f = neu / zoom;
    const sx = (flaeche.scrollLeft + x) * f - x, sy = (flaeche.scrollTop + y) * f - y;
    zoom = neu;
    inhalt.style.width = `${zoom * 100}%`;
    inhalt.style.setProperty('--zoom', zoom);
    flaeche.scrollLeft = sx; flaeche.scrollTop = sy;
    prozent.textContent = `${Math.round(zoom * 100)} %`;
    clearTimeout(warte);
    warte = setTimeout(() => inhalt.querySelectorAll('.pdfseite').forEach(s => s.sichtbar && s.male()), 250);
  }

  // Zwei-Finger-Zoom
  let griff = null;
  const abstand = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  flaeche.addEventListener('touchstart', e => { griff = e.touches.length === 2 ? { d: abstand(e.touches), z: zoom } : null; }, { passive: true });
  flaeche.addEventListener('touchmove', e => {
    if (!griff || e.touches.length !== 2) return;
    e.preventDefault();
    const r = flaeche.getBoundingClientRect();
    zoomen(griff.z * abstand(e.touches) / griff.d, (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top);
  }, { passive: false });
  flaeche.addEventListener('touchend', e => { if (e.touches.length < 2) griff = null; });
  flaeche.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const r = flaeche.getBoundingClientRect();
    zoomen(zoom * Math.exp(-e.deltaY / 200), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  dialog.addEventListener('close', () => {
    offen = false;
    clearTimeout(warte);
    beobachter.disconnect();
    urls.forEach(u => URL.revokeObjectURL(u));
    pdfs.forEach(p => p.destroy());
    dialog.remove();
  });
  dialog.showModal();

  function pdfSeite(pdf, nr, breite, hoehe) {
    const huelle = el('div', 'pdfseite');
    huelle.style.aspectRatio = `${breite} / ${hoehe}`;
    let auftrag = null, gemalt = 0;
    huelle.male = async () => {
      const ziel = huelle.clientWidth * (window.devicePixelRatio || 1);
      if (!ziel || Math.abs(gemalt - ziel) < 2) return;
      gemalt = ziel;
      auftrag?.cancel();
      try {
        const s = await pdf.getPage(nr);
        const roh = s.getViewport({ scale: 1 });
        // Obergrenze, damit das Handy nicht an zu großen Bildern scheitert
        const skala = Math.min(ziel / roh.width, Math.sqrt(12e6 / (roh.width * roh.height)));
        const sicht = s.getViewport({ scale: skala });
        const c = el('canvas');
        c.width = Math.floor(sicht.width); c.height = Math.floor(sicht.height);
        const a = s.render({ canvasContext: c.getContext('2d'), viewport: sicht });
        auftrag = a;
        await a.promise;
        if (auftrag === a && offen) huelle.replaceChildren(c);
      } catch (e) {
        if (e?.name !== 'RenderingCancelledException' && offen) huelle.replaceChildren(el('p', '', 'Diese Seite lässt sich nicht anzeigen.'));
      }
    };
    huelle.leere = () => { auftrag?.cancel(); auftrag = null; gemalt = 0; huelle.replaceChildren(); };
    return huelle;
  }

  const seiten = [], blaetter = new Map();
  const dazu = (knoten, name, kennung) => {
    const f = el('figure', 'original-seite'), blatt = el('div', 'seitenblatt');
    blatt.append(knoten);
    if (kennung) blaetter.set(kennung, blatt);
    f.append(el('figcaption', '', name), blatt);
    inhalt.append(f);
    seiten.push(f);
  };

  if (projekt.quelltext) {
    dazu(el('pre', 'original-text', projekt.quelltext), projekt.dateien.length ? 'Text' : 'Text der Anleitung');
  }
  for (const d of projekt.dateien) {
    const datei = await holeDatei(d.id);
    if (!offen) return;
    if (!datei) { dazu(el('p', '', 'Diese Datei fehlt im Speicher.'), d.name); continue; }
    if (d.typ === 'application/pdf') {
      try {
        const pdf = await oeffnePdf(datei.daten);
        pdfs.push(pdf);
        for (let i = 1; i <= pdf.numPages; i++) {
          const v = (await pdf.getPage(i)).getViewport({ scale: 1 });
          if (!offen) return;
          const s = pdfSeite(pdf, i, v.width, v.height);
          dazu(s, `${d.name} – Seite ${i} von ${pdf.numPages}`, `${d.id}#${i}`);
          beobachter.observe(s);
        }
      } catch { if (offen) dazu(el('p', '', 'Dieses PDF lässt sich nicht öffnen.'), d.name); }
    } else {
      const bild = el('img');
      const url = URL.createObjectURL(new Blob([datei.daten], { type: datei.typ }));
      urls.push(url);
      bild.alt = d.name;
      bild.src = url;
      try { await bild.decode(); } catch { /* Bild wird trotzdem eingehängt */ }
      if (!offen) return;
      dazu(bild, d.name, `${d.id}#1`);
    }
  }
  if (!seiten.length) inhalt.append(el('p', 'leer', 'Für dieses Projekt ist kein Original gespeichert. Du kannst es im Projekt-Menü unter „Name, Foto und Dateien“ hinzufügen.'));
  if (seite && projekt.dateien.length) {
    // Gezählt werden nur PDF-Seiten und Bilder, nicht der eingefügte Text davor.
    const davor = projekt.quelltext ? 1 : 0;
    seiten[Math.min(seite + davor, seiten.length) - 1]?.scrollIntoView({ block: 'start' });
  }
  if (mit && blaetter.size) schriftMitlesen({ mit, fuss, flaeche, blaetter, dialog, zoomen, zoom: () => zoom });
}

/** Rahmen um das Muster setzen, dann wandert eine Markierung Reihe für Reihe mit. */
function schriftMitlesen({ mit, fuss, flaeche, blaetter, dialog, zoomen, zoom }) {
  const taste = (text, klasse, fn, name) => {
    const b = el('button', klasse, text);
    b.type = 'button'; b.onclick = fn;
    if (name) b.setAttribute('aria-label', name);
    return b;
  };
  const zahlfeld = (name, wert) => {
    const l = el('label', 'schrift-zahl'), ein = el('input');
    ein.type = 'number'; ein.inputMode = 'numeric'; ein.min = 1; ein.value = wert ?? '';
    l.append(el('span', '', name), ein);
    return { l, ein, wert: () => (/^\d+$/.test(ein.value.trim()) ? Number(ein.value) : 0) };
  };
  let schrift = mit.chart(), rahmen = null;
  const lege = (e, v) => { for (const [k, w] of [['left', v.x], ['top', v.y], ['width', v.b], ['height', v.h]]) e.style[k] = `${w * 100}%`; };
  const weg = () => { rahmen?.remove(); rahmen = null; };
  const mitte = (e, auchQuer) => {
    const r = e.getBoundingClientRect(), f = flaeche.getBoundingClientRect();
    flaeche.scrollTop += r.top + r.height / 2 - f.top - f.height / 2;
    if (auchQuer) flaeche.scrollLeft += r.left + r.width / 2 - f.left - f.width / 2;
  };

  // 1. Zur Strickschrift blättern
  function suchen() {
    weg();
    fuss.replaceChildren(el('p', '', 'Blättere zum Chart und zoome ihn groß. Du markierst ihn nur einmal: am besten den ganzen Chart, auch wenn er über mehrere Aufgaben geht.'),
      taste('Chart hier markieren', 'knopf haupt breit', () => {
        const f = flaeche.getBoundingClientRect();
        const sicht = [...blaetter].map(([kennung, b]) => {
          const r = b.getBoundingClientRect();
          return { kennung, r, l: Math.max(r.left, f.left), o: Math.max(r.top, f.top), re: Math.min(r.right, f.right), u: Math.min(r.bottom, f.bottom) };
        }).sort((a, b) => (b.u - b.o) - (a.u - a.o))[0];
        const { r, l, o, re, u } = sicht, w = re - l, ho = Math.max(40, u - o);
        markieren({ datei: sicht.kennung, x: (l + w * .15 - r.left) / r.width, y: (o + ho * .15 - r.top) / r.height, b: w * .7 / r.width, h: ho * .7 / r.height, reihen: mit.reihen, vonOben: false });
      }));
  }

  // 2. Ecken ziehen, Reihen zählen
  function markieren(start) {
    weg();
    const v = { ...start }, k = schrift ? musterreihe() : null;
    rahmen = el('div', 'schrift-rahmen');
    blaetter.get(v.datei).append(rahmen);
    const reihen = zahlfeld('Reihen im Chart', v.reihen), jetzt = zahlfeld('Ich bin in Chart-Reihe', k ?? (v.reihen ? mit.n() % v.reihen + 1 : 1));
    const zeige = () => { lege(rahmen, v); rahmen.style.backgroundSize = `100% ${100 / Math.max(1, Math.min(300, reihen.wert()))}%`; rahmen.classList.toggle('linien', reihen.wert() > 1); };
    for (const ecke of ['lo', 'ru']) {
      const g = taste('', `griff ${ecke}`, null, ecke === 'lo' ? 'Ecke oben links' : 'Ecke unten rechts');
      let von = null;
      const schiebe = (dx, dy) => {
        const min = .01, klemm = (x, a, b) => Math.min(b, Math.max(a, x));
        if (ecke === 'lo') { const re = v.x + v.b, u = v.y + v.h; v.x = klemm(v.x + dx, 0, re - min); v.y = klemm(v.y + dy, 0, u - min); v.b = re - v.x; v.h = u - v.y; }
        else { v.b = klemm(v.b + dx, min, 1 - v.x); v.h = klemm(v.h + dy, min, 1 - v.y); }
        zeige();
      };
      g.addEventListener('pointerdown', e => { g.setPointerCapture(e.pointerId); von = [e.clientX, e.clientY]; e.preventDefault(); });
      g.addEventListener('pointermove', e => {
        if (!von) return;
        const r = rahmen.parentNode.getBoundingClientRect();
        schiebe((e.clientX - von[0]) / r.width, (e.clientY - von[1]) / r.height);
        von = [e.clientX, e.clientY];
      });
      for (const t of ['pointerup', 'pointercancel']) g.addEventListener(t, () => { von = null; });
      g.addEventListener('keydown', e => {
        const w = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (w) { e.preventDefault(); schiebe(w[0] * .002 / zoom(), w[1] * .002 / zoom()); }
      });
      rahmen.append(g);
    }
    reihen.ein.addEventListener('input', zeige);
    const richtung = el('label', 'schrift-zahl'), wahl = el('select');
    for (const [w, t] of [['', 'unten'], ['1', 'oben']]) { const o = el('option', '', t); o.value = w; o.selected = !!w === !!v.vonOben; wahl.append(o); }
    richtung.append(el('span', '', 'Chart-Reihe 1 ist'), wahl);
    const zahlen = el('div', 'schrift-zahlen'); zahlen.append(reihen.l, jetzt.l, richtung);
    const fehler = el('p', 'fehler'); fehler.setAttribute('role', 'alert');
    const knoepfe = el('div', 'knopfreihe');
    knoepfe.append(taste('Zurück', 'knopf', () => { if (schrift) mitlesen(true); else suchen(); }), taste('Fertig', 'knopf haupt', async () => {
      const r = reihen.wert(), j = jetzt.wert();
      if (r < 1 || r > 300) { fehler.textContent = 'Wie viele Reihen hat der Chart von unten bis oben?'; reihen.ein.focus(); return; }
      if (j < 1 || j > r) { fehler.textContent = `Die Chart-Reihe liegt zwischen 1 und ${r}.`; jetzt.ein.focus(); return; }
      v.reihen = r; v.vonOben = !!wahl.value; v.versatz = ((j - 1 - mit.n()) % r + r) % r;
      await mit.speichern(v, j);
      schrift = v; mitlesen(true);
    }));
    fuss.replaceChildren(el('p', '', 'Ziehe die zwei Punkte auf die Ecken des Charts, ohne Zahlen und Rand.'),
      zahlen, ...(mit.setztReihen() ? [el('p', 'klein', 'Die Aufgabe bekommt so viele Reihen zum Abhaken, wie der Chart hat.')] : []), fehler, knoepfe);
    zeige(); mitte(rahmen, true);
  }

  // 3. Mitlesen und abhaken
  const musterreihe = () => (mit.n() + (schrift.versatz || 0)) % schrift.reihen + 1;
  function mitlesen(springen) {
    if (mit.n() === null) {
      if (!mit.weiter()) { dialog.close(); return; }
      schrift = mit.chart();
    }
    weg();
    const k = musterreihe(), r = schrift.reihen;
    rahmen = el('div', 'schrift-feld'); lege(rahmen, schrift);
    const band = el('div', 'schrift-reihe'), fertig = el('div', 'schrift-fertig');
    const oben = schrift.vonOben ? k - 1 : r - k;
    lege(band, { x: 0, y: oben / r, b: 1, h: 1 / r });
    lege(fertig, { x: 0, y: schrift.vonOben ? 0 : (oben + 1) / r, b: 1, h: (k - 1) / r });
    rahmen.append(fertig, band);
    blaetter.get(schrift.datei).append(rahmen);
    const danach = fn => async () => { const p = fn(); mitlesen(false); await p; };
    const stand = el('div', 'schrift-stand'), zeile = el('div', 'schrift-tasten');
    stand.setAttribute('aria-live', 'polite');
    stand.append(el('strong', '', mit.text()), el('span', 'klein', `Chart-Reihe ${k} von ${r}`));
    zeile.append(taste('', 'knopf rund bild', danach(mit.zurueck), 'Rückgängig'), stand, taste('✓', 'taste plus', danach(mit.haken), 'Reihe abhaken'));
    zeile.firstChild.append(el('span', 'bild-zurueck'));
    const schiebe = d => async () => {
      schrift = { ...schrift, versatz: ((schrift.versatz || 0) + d + r) % r };
      const p = mit.merke(schrift);
      mitlesen(false); await p;
    };
    const richten = el('div', 'schrift-richten');
    richten.append(el('span', '', 'Falsche Reihe markiert?'), taste('−', 'knopf rund', schiebe(-1), 'Markierung eine Reihe zurück'), taste('+', 'knopf rund', schiebe(1), 'Markierung eine Reihe weiter'), taste('Neu markieren', 'knopf leise', () => markieren(schrift)));
    fuss.replaceChildren(el('p', 'schrift-anweisung', mit.anweisung()), zeile, richten);
    if (springen) zoomen(.94 / schrift.b);
    mitte(band, springen);
  }

  if (schrift && blaetter.has(schrift.datei)) mitlesen(true); else { schrift = null; suchen(); }
}
