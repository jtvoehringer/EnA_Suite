-- ============================================================
-- Kategorien je Mandant ausblenden
--
-- System-Kategorien (tenant_id IS NULL) gelten für alle Kanzleien und
-- werden teils vom Code vorausgesetzt (AfA 7010, Anlagenkauf 0660 …);
-- sie lassen sich deshalb nicht löschen. Wer eine Kategorie nie
-- braucht (z. B. "Erlöse 13% USt"), blendet sie hier für seinen
-- Betrieb aus: sie verschwindet aus den Auswahllisten, bestehende
-- Buchungen behalten sie.
-- ============================================================
CREATE TABLE hidden_categories (
  client_id   uuid NOT NULL REFERENCES clients(id)    ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_id, category_id)
);

ALTER TABLE hidden_categories ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Klient verwaltet ausgeblendete Kategorien" ON hidden_categories FOR ALL
  USING (client_id IN (SELECT get_my_client_ids()))
  WITH CHECK (client_id IN (SELECT get_my_client_ids()));
CREATE POLICY "Kanzlei liest ausgeblendete Kategorien" ON hidden_categories FOR SELECT
  USING (get_my_role() IN ('admin', 'kanzlei')
     AND client_id IN (SELECT id FROM clients WHERE tenant_id = get_my_tenant_id()));
CREATE POLICY "Superadmin: alle ausgeblendeten Kategorien" ON hidden_categories FOR ALL
  USING (is_superadmin());

REVOKE ALL ON hidden_categories FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON hidden_categories TO authenticated, service_role;
