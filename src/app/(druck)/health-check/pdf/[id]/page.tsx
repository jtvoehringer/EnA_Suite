// Kunden-Health-Check – Druckansicht eines Laufs (/health-check/pdf/<id>).
// Kundenfassung im ICP-Briefdesign zum Übermitteln: interne Vermerke
// fallen weg (kundenPunkt), der ganze interne Bericht bleibt draußen.
// Das PDF erzeugt der Browser über „Drucken → Als PDF speichern“.

import {
  AMPEL_LABEL, DB_GRENZE_MB, kennzahlTon, kundenPunkt, kundenPunkte, zahl, type Ampel,
} from '@/lib/healthcheck';
import { ladeLauf } from '@/app/(dashboard)/health-check/daten';
import DruckLeiste from './DruckLeiste';

export const dynamic = 'force-dynamic';

const ZONE = 'Europe/Vienna';

const TITEL: Record<Ampel, string> = {
  gruen: 'alles in Ordnung',
  gelb: 'in Ordnung, mit Hinweisen',
  rot: 'Handlungsbedarf',
};
const AMPEL_TEXT: Record<Ampel, string> = { gruen: 'keine Alarme', gelb: 'Hinweise', rot: 'Alarm' };
const AMPEL_FARBE: Record<Ampel, string> = { gruen: '#2E8B57', gelb: '#D98E04', rot: '#C0392B' };

function langesDatum(iso: string): string {
  const d = new Date(iso);
  const tag = new Intl.DateTimeFormat('de-AT', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  const zeit = new Intl.DateTimeFormat('de-AT', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' }).format(d);
  return `${tag}, ${zeit}`;
}

/** JJJJ-MM-TT in Wiener Zeit (en-CA liefert genau dieses Format) */
function isoTag(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

const BEWERTUNG = {
  navy: { text: 'in Ordnung', klasse: 'ok' },
  warn: { text: 'beobachten', klasse: 'warn' },
  crit: { text: 'Handlungsbedarf', klasse: 'crit' },
} as const;

type Ton = keyof typeof BEWERTUNG;

export default async function HealthCheckPdfPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const l = await ladeLauf(id);

  const sekunden = l.seiten_ms_max === null ? null : l.seiten_ms_max / 1000;
  const zusammenfassung = l.zusammenfassung ? kundenPunkt(l.zusammenfassung) : null;

  const abschnitte = [
    { titel: 'Alarme', punkte: kundenPunkte(l.alarme), warn: true },
    { titel: 'Neu seit dem letzten Lauf', punkte: kundenPunkte(l.neu), warn: false },
    { titel: 'Hinweise', punkte: kundenPunkte(l.warnungen), warn: false },
    { titel: 'Bekannt und eingeplant', punkte: kundenPunkte(l.bekannt), warn: false },
  ].filter(a => a.punkte.length > 0);

  const zeilen: { bereich: string; wert: string; ton: Ton | null }[] = [
    { bereich: 'Langsamste Shop-Seite', wert: zahl(sekunden, 's'), ton: l.seiten_ms_max === null ? null : kennzahlTon('seiten_ms_max', l.seiten_ms_max) },
    { bereich: 'Datenbank', wert: l.db_mb === null ? '–' : `${zahl(l.db_mb, 'MB')} (Grenze ${zahl(DB_GRENZE_MB, 'MB')})`, ton: l.db_mb === null ? null : kennzahlTon('db_mb', l.db_mb) },
    { bereich: 'SSL-Zertifikat gültig noch', wert: zahl(l.ssl_tage, 'Tage'), ton: l.ssl_tage === null ? null : kennzahlTon('ssl_tage', l.ssl_tage) },
    { bereich: 'Offene Plugin-Updates', wert: zahl(l.plugin_updates), ton: l.plugin_updates === null ? null : kennzahlTon('plugin_updates', l.plugin_updates) },
    {
      bereich: 'Bestellungen in Wartestellung',
      wert: `${zahl(l.wartestellung)}${l.bearbeitung !== null ? ` (${zahl(l.bearbeitung)} in Bearbeitung)` : ''}`,
      ton: l.wartestellung === null ? null : kennzahlTon('wartestellung', l.wartestellung),
    },
  ];

  const kacheln = [
    { wert: zahl(sekunden, 's'), label: 'langsamste Shop-Seite' },
    { wert: zahl(l.db_mb, 'MB'), label: 'Datenbank' },
    { wert: zahl(l.ssl_tage, 'Tage'), label: 'SSL-Zertifikat gültig' },
    { wert: zahl(l.plugin_updates), label: 'offene Plugin-Updates' },
  ];

  return (
    <>
      {/* Der Titel wird beim Speichern als Dateiname vorgeschlagen */}
      <title>{`Healthcheck_${l.firma}_${isoTag(l.datum)}_ICP`}</title>
      <style>{CSS}</style>
      <DruckLeiste />
      <div className="sheet" contentEditable suppressContentEditableWarning spellCheck={false}>
        <div className="letterhead">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icp-lockup-navy.png" alt="ICP Solutions" />
          <div className="sender">
            <b>ICP Solutions · Jörgen Vöhringer</b><br />
            Wienerstraße 103, 2352 Gumpoldskirchen<br />
            +43 664 5149383 · jv@icp-consultants.at
          </div>
        </div>

        <div className="eyebrow">Health-Check · {langesDatum(l.datum)}</div>
        <h1>{l.firma}: {TITEL[l.ampel]}</h1>
        <div className="ampel" style={{ background: AMPEL_FARBE[l.ampel] }}>
          ● {AMPEL_LABEL[l.ampel]} · {AMPEL_TEXT[l.ampel]}
        </div>

        <p>
          Die Website wird jeden Morgen automatisch geprüft: Shop, Bestellungen, Datenbank, Sicherungen,
          SSL-Zertifikat und Mail-Einstellungen. Die Prüfung arbeitet nur lesend und ändert nichts an der Website.
          {zusammenfassung ? <> {zusammenfassung}</> : null}
        </p>

        <div className="kpi">
          {kacheln.map(k => (
            <div key={k.label}><b>{k.wert}</b><span>{k.label}</span></div>
          ))}
        </div>

        <h2>Kennzahlen</h2>
        <table>
          <thead><tr><th>Bereich</th><th>Wert</th><th>Bewertung</th></tr></thead>
          <tbody>
            {zeilen.map(z => (
              <tr key={z.bereich}>
                <td className="k">{z.bereich}</td>
                <td>{z.wert}</td>
                <td className={z.ton ? BEWERTUNG[z.ton].klasse : 'grau'}>{z.ton ? BEWERTUNG[z.ton].text : 'nicht geprüft'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {abschnitte.map(a => (
          <div key={a.titel} className={a.warn ? 'box warn' : 'box'}>
            <h3>{a.titel}</h3>
            <ul>{a.punkte.map((p, i) => <li key={i}>{p}</li>)}</ul>
          </div>
        ))}

        <p className="small">
          Geprüft durch ICP Solutions. Die Prüfung läuft täglich; Auffälligkeiten melden wir, sobald sie auftreten.
        </p>
        <p>Bei Fragen ruf mich gerne an. Liebe Grüße, Jörgen</p>
      </div>
    </>
  );
}

// ICP-Briefdesign wie die übrigen Kundendokumente (Umsetzungsprotokoll, Projektplan).
// Schriften kommen aus dem Root-Layout (--font-space-grotesk, --font-plex-mono).
const CSS = `
  :root{ --navy:#14355C; --accent:#47A6CC; --slate:#45566B; --grey:#6C7C90; --line:#D9DFE7; --bg-soft:#F3F6F9; --ok:#2E8B57; }
  html, body{ background:#E9EDF2 !important; }
  html{ -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .sheet{ font-family:var(--font-space-grotesk),Helvetica,Arial,sans-serif; font-size:9.2pt; line-height:1.42; color:#1F2A37;
    background:#fff; width:210mm; min-height:297mm; margin:0 auto 12mm; padding:18mm 20mm; box-shadow:0 1px 6px rgba(20,53,92,.15); outline:none; }
  .sheet *{ box-sizing:border-box; }
  .letterhead{ display:flex; justify-content:space-between; align-items:flex-start; border-bottom:1px solid var(--line); padding-bottom:4mm; margin-bottom:7mm; }
  .letterhead img{ height:12mm; width:auto; }
  .sender{ text-align:right; font-size:8.3pt; color:var(--slate); line-height:1.45; }
  .sender b{ color:var(--navy); font-weight:600; }
  .eyebrow{ font-family:var(--font-plex-mono),monospace; font-size:8pt; letter-spacing:.25em; text-transform:uppercase; color:var(--accent); margin-bottom:1mm; }
  .sheet h1{ font-size:20pt; line-height:1.15; color:var(--navy); font-weight:600; margin:0 0 4mm; letter-spacing:-.01em; }
  .sheet h2{ font-size:12.5pt; color:var(--navy); font-weight:600; margin:5mm 0 2mm; }
  .sheet h3{ font-size:10pt; color:var(--navy); font-weight:600; margin:0 0 1.2mm; }
  .sheet p{ margin:0 0 2.6mm; }
  .sheet ul{ margin:0; padding-left:5mm; list-style:disc; }
  .sheet li{ margin-bottom:1mm; }
  .ampel{ display:inline-block; font-family:var(--font-plex-mono),monospace; font-size:8pt; letter-spacing:.15em; text-transform:uppercase; color:#fff; padding:1mm 3mm; border-radius:2px; margin-bottom:3mm; }
  .sheet table{ width:100%; border-collapse:collapse; font-size:8.5pt; margin:1.5mm 0 3.5mm; }
  .sheet th{ text-align:left; font-family:var(--font-plex-mono),monospace; font-weight:500; font-size:7.2pt; letter-spacing:.1em; text-transform:uppercase; color:#fff; background:var(--navy); padding:1.5mm 2.5mm; }
  .sheet td{ padding:1.2mm 2.5mm; border-bottom:1px solid var(--line); vertical-align:top; }
  .sheet tr{ break-inside:avoid; }
  .sheet tbody tr:nth-child(even) td{ background:#FAFBFC; }
  td.k{ font-weight:600; color:var(--navy); }
  td.ok{ color:var(--ok); font-weight:600; } td.warn{ color:#B57400; font-weight:600; } td.crit{ color:#C0392B; font-weight:600; } td.grau{ color:var(--grey); }
  .kpi{ display:grid; grid-template-columns:repeat(4,1fr); gap:3mm; margin:2mm 0 2mm; }
  .kpi div{ background:var(--bg-soft); border-top:3px solid var(--accent); padding:2.5mm 3mm; }
  .kpi b{ display:block; font-size:15pt; color:var(--navy); font-weight:600; line-height:1.1; }
  .kpi span{ font-family:var(--font-plex-mono),monospace; font-size:6.8pt; letter-spacing:.06em; text-transform:uppercase; color:var(--grey); }
  .box{ background:var(--bg-soft); border-left:3px solid var(--accent); padding:3mm 4mm; border-radius:0 3px 3px 0; break-inside:avoid; margin:2.5mm 0; }
  .box.warn{ border-left-color:#C0392B; background:#FDF0EE; }
  .sheet .small{ font-size:8pt; color:var(--grey); margin-top:4mm; }
  .leiste{ display:flex; align-items:center; gap:8px; width:210mm; margin:10mm auto 4mm; font-family:var(--font-space-grotesk),sans-serif; }
  .btn-print{ background:#14355C; color:#fff; border:none; padding:8px 18px; border-radius:6px; font-size:13px; font-weight:600; cursor:pointer; }
  .btn-close{ background:#fff; color:#374151; border:1px solid #D9DFE7; padding:8px 18px; border-radius:6px; font-size:13px; font-weight:600; cursor:pointer; }
  .leiste-hinweis{ font-size:12px; color:#6C7C90; margin-left:8px; }
  @page{ size:A4; margin:0; }
  @media print{
    .no-print{ display:none !important; }
    html, body{ background:#fff !important; }
    .sheet{ box-shadow:none; margin:0; min-height:0; }
  }
`;
