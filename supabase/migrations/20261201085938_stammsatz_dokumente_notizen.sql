-- ============================================================
-- Kunden- und Lieferanten-Stammsatz: Dateien und Notizen
--
-- partner_documents – Verträge, Aufträge und sonstige Unterlagen,
--   die am Kunden oder Lieferanten hängen. Die Dateien liegen im
--   bestehenden Bucket "belege" unter {client_id}/stammsatz/…;
--   dessen Storage-Policies prüfen den Mandantenordner bereits.
-- partner_notes – freie Notizen für die Aktivitätenliste. Alles
--   andere dort (Rechnung erstellt/versendet/bezahlt, Datei
--   hochgeladen) wird zur Laufzeit aus den Fachtabellen gelesen.
-- ============================================================

CREATE TABLE partner_documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id    uuid NOT NULL REFERENCES clients(id)   ON DELETE CASCADE,
  customer_id  uuid REFERENCES customers(id) ON DELETE CASCADE,
  supplier_id  uuid REFERENCES suppliers(id) ON DELETE CASCADE,
  doc_type     text NOT NULL DEFAULT 'sonstiges'
                 CHECK (doc_type IN ('vertrag', 'auftrag', 'angebot', 'sonstiges')),
  file_name    text NOT NULL,
  storage_path text NOT NULL,
  mime_type    text,
  file_size    integer,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT partner_documents_genau_ein_partner
    CHECK ((customer_id IS NULL) <> (supplier_id IS NULL)),
  CONSTRAINT partner_documents_pfad_im_mandantenordner
    CHECK (storage_path LIKE client_id::text || '/%'),
  CONSTRAINT partner_documents_groesse
    CHECK (file_size IS NULL OR (file_size > 0 AND file_size <= 10485760))
);
CREATE INDEX idx_partner_documents_customer ON partner_documents (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX idx_partner_documents_supplier ON partner_documents (supplier_id) WHERE supplier_id IS NOT NULL;

CREATE TABLE partner_notes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid NOT NULL REFERENCES clients(id)   ON DELETE CASCADE,
  customer_id uuid REFERENCES customers(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES suppliers(id) ON DELETE CASCADE,
  note_date   date NOT NULL DEFAULT CURRENT_DATE,
  body        text NOT NULL CHECK (btrim(body) <> ''),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT partner_notes_genau_ein_partner
    CHECK ((customer_id IS NULL) <> (supplier_id IS NULL))
);
CREATE INDEX idx_partner_notes_customer ON partner_notes (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX idx_partner_notes_supplier ON partner_notes (supplier_id) WHERE supplier_id IS NOT NULL;

-- RLS: Klient verwaltet, Kanzlei liest, Superadmin alles. Der Partner
-- muss zum selben Mandanten gehören wie die Zeile.
ALTER TABLE partner_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE partner_notes     ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Klient verwaltet Stammsatz-Dokumente" ON partner_documents FOR ALL
  USING (client_id IN (SELECT get_my_client_ids()))
  WITH CHECK (
    client_id IN (SELECT get_my_client_ids())
    AND (customer_id IS NULL OR customer_id IN (SELECT c.id FROM customers c WHERE c.client_id = partner_documents.client_id))
    AND (supplier_id IS NULL OR supplier_id IN (SELECT s.id FROM suppliers s WHERE s.client_id = partner_documents.client_id))
  );
CREATE POLICY "Kanzlei liest Stammsatz-Dokumente" ON partner_documents FOR SELECT
  USING (get_my_role() IN ('admin', 'kanzlei')
     AND client_id IN (SELECT id FROM clients WHERE tenant_id = get_my_tenant_id()));
CREATE POLICY "Superadmin: alle Stammsatz-Dokumente" ON partner_documents FOR ALL
  USING (is_superadmin());

CREATE POLICY "Klient verwaltet Stammsatz-Notizen" ON partner_notes FOR ALL
  USING (client_id IN (SELECT get_my_client_ids()))
  WITH CHECK (
    client_id IN (SELECT get_my_client_ids())
    AND (customer_id IS NULL OR customer_id IN (SELECT c.id FROM customers c WHERE c.client_id = partner_notes.client_id))
    AND (supplier_id IS NULL OR supplier_id IN (SELECT s.id FROM suppliers s WHERE s.client_id = partner_notes.client_id))
  );
CREATE POLICY "Kanzlei liest Stammsatz-Notizen" ON partner_notes FOR SELECT
  USING (get_my_role() IN ('admin', 'kanzlei')
     AND client_id IN (SELECT id FROM clients WHERE tenant_id = get_my_tenant_id()));
CREATE POLICY "Superadmin: alle Stammsatz-Notizen" ON partner_notes FOR ALL
  USING (is_superadmin());

REVOKE ALL ON partner_documents, partner_notes FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON partner_documents, partner_notes TO authenticated, service_role;
