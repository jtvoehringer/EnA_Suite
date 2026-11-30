'use client';

// Bedienleiste der Health-Check-Druckansicht. Kein automatischer Druck:
// Der Text lässt sich vorher direkt auf der Seite anpassen.
export default function DruckLeiste() {
  return (
    <div className="no-print leiste">
      <button className="btn-print" onClick={() => window.print()}>Als PDF speichern</button>
      <button className="btn-close" onClick={() => window.close()}>Schließen</button>
      <span className="leiste-hinweis">
        Texte lassen sich vor dem Speichern direkt anklicken und ändern. Im Druckdialog „Als PDF speichern“ wählen.
      </span>
    </div>
  );
}
