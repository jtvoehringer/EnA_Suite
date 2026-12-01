-- ============================================================
-- Daueraufträge: Kunde/Lieferant, Rechnungsweg, Protokoll
--
-- Bisher legte der Tageslauf für jeden Dauerauftrag am Stichtag eine
-- Buchung an. Für Einnahmen aus Verträgen ist das falsch: der Betrieb
-- rechnet nach dem Zuflussprinzip, gebucht wird erst bei Zahlung.
-- Neu gibt es deshalb zwei Wege:
--   mode = 'booking'  – wie bisher, Buchung am Stichtag (Ausgaben)
--   mode = 'invoice'  – am Stichtag entsteht eine Ausgangsrechnung
--                       mit Nummer (offener Posten); gebucht wird
--                       erst über rechnung_bezahlt_buchen().
-- Außerdem lief der Tageslauf in einer einzigen Transaktion: ein
-- Termin in einem abgeschlossenen Monat brach ihn für ALLE Mandanten
-- ab, ohne Spur. Jetzt läuft jeder Auftrag für sich, das Ergebnis
-- steht in recurring_runs.
-- ============================================================

-- 1. Dauerauftrag: Partner, Weg, Positionstext, Ende -------------
ALTER TABLE recurring_transactions
  ADD COLUMN mode        text NOT NULL DEFAULT 'booking',
  ADD COLUMN customer_id uuid REFERENCES customers(id) ON DELETE RESTRICT,
  ADD COLUMN supplier_id uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  ADD COLUMN item_text   text,
  ADD COLUMN end_date    date,
  ADD COLUMN updated_at  timestamptz NOT NULL DEFAULT now();

ALTER TABLE recurring_transactions
  ADD CONSTRAINT recurring_transactions_mode_check
    CHECK (mode IN ('booking', 'invoice')),
  ADD CONSTRAINT recurring_transactions_invoice_needs_customer
    CHECK (mode <> 'invoice' OR (type = 'income' AND customer_id IS NOT NULL)),
  ADD CONSTRAINT recurring_transactions_partner_matches_type
    CHECK ((customer_id IS NULL OR type = 'income')
       AND (supplier_id IS NULL OR type = 'expense'));

COMMENT ON COLUMN recurring_transactions.mode IS
  'booking = Buchung am Stichtag; invoice = Ausgangsrechnung am Stichtag, Buchung erst bei Zahlung';
COMMENT ON COLUMN recurring_transactions.item_text IS
  'Positionstext der Rechnung. Platzhalter: {MONAT} {JAHR} {QUARTAL} {VORMONAT} {VORMONAT_JAHR}';

CREATE INDEX idx_recurring_customer ON recurring_transactions (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX idx_recurring_supplier ON recurring_transactions (supplier_id) WHERE supplier_id IS NOT NULL;

CREATE TRIGGER trg_recurring_transactions_updated_at
  BEFORE UPDATE ON recurring_transactions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Kunde und Lieferant müssen zum selben Mandanten gehören.
CREATE OR REPLACE FUNCTION check_recurring_partner_client()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.customer_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM customers WHERE id = NEW.customer_id AND client_id = NEW.client_id
  ) THEN
    RAISE EXCEPTION 'Der Kunde gehört nicht zu diesem Mandanten.';
  END IF;
  IF NEW.supplier_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM suppliers WHERE id = NEW.supplier_id AND client_id = NEW.client_id
  ) THEN
    RAISE EXCEPTION 'Der Lieferant gehört nicht zu diesem Mandanten.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION check_recurring_partner_client() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_recurring_partner_client
  BEFORE INSERT OR UPDATE ON recurring_transactions
  FOR EACH ROW EXECUTE FUNCTION check_recurring_partner_client();

-- 2. Buchung kennt den Lieferanten, Rechnung ihren Dauerauftrag ---
ALTER TABLE transactions
  ADD COLUMN supplier_id uuid REFERENCES suppliers(id) ON DELETE SET NULL;
CREATE INDEX idx_transactions_supplier ON transactions (supplier_id) WHERE supplier_id IS NOT NULL;

CREATE OR REPLACE FUNCTION check_transaction_supplier_client()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.supplier_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM suppliers WHERE id = NEW.supplier_id AND client_id = NEW.client_id
  ) THEN
    RAISE EXCEPTION 'Der Lieferant gehört nicht zu diesem Mandanten.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION check_transaction_supplier_client() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_transactions_supplier_client
  BEFORE INSERT OR UPDATE OF supplier_id, client_id ON transactions
  FOR EACH ROW EXECUTE FUNCTION check_transaction_supplier_client();

ALTER TABLE invoices
  ADD COLUMN recurring_id uuid REFERENCES recurring_transactions(id) ON DELETE SET NULL;
CREATE INDEX idx_invoices_recurring ON invoices (recurring_id) WHERE recurring_id IS NOT NULL;

-- 3. Protokoll der Läufe -----------------------------------------
-- Eine Zeile je Dauerauftrag und Stichtag. Ein fehlgeschlagener
-- Termin bleibt fällig und wird am nächsten Tag erneut versucht;
-- die Zeile wird dann überschrieben statt vervielfacht.
CREATE TABLE recurring_runs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recurring_id   uuid NOT NULL REFERENCES recurring_transactions(id) ON DELETE CASCADE,
  client_id      uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  run_date       date NOT NULL,
  status         text NOT NULL CHECK (status IN ('ok', 'error')),
  transaction_id uuid REFERENCES transactions(id) ON DELETE SET NULL,
  invoice_id     uuid REFERENCES invoices(id) ON DELETE SET NULL,
  message        text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recurring_id, run_date)
);
CREATE INDEX idx_recurring_runs_client ON recurring_runs (client_id, run_date DESC);

ALTER TABLE recurring_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Klient sieht eigene Dauerauftragsläufe" ON recurring_runs
  FOR SELECT USING (client_id IN (SELECT get_my_client_ids()));
CREATE POLICY "Superadmin: alle Dauerauftragsläufe" ON recurring_runs
  FOR ALL USING (is_superadmin());

-- Geschrieben wird nur vom Tageslauf.
REVOKE ALL ON recurring_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON recurring_runs TO authenticated;
GRANT ALL ON recurring_runs TO service_role;

-- 4. Rechnungsnummer ohne angemeldeten Benutzer -------------------
-- naechste_rechnungsnummer() prüft auth.uid() – im Tageslauf gibt es
-- keinen Benutzer. Die Vergabe wandert unverändert in eine interne
-- Funktion; die öffentliche prüft weiterhin und ruft sie auf.
CREATE OR REPLACE FUNCTION rechnungsnummer_vergeben_intern(p_client_id uuid, p_datum date)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_prefix     TEXT;
  v_digits     INT;
  v_suffix     TEXT;
  v_jahr       INT;
  v_zaehljahr  INT;
  v_nr         INT;
BEGIN
  SELECT invoice_prefix, invoice_nr_digits, invoice_suffix
    INTO v_prefix, v_digits, v_suffix
  FROM client_branding
  WHERE client_id = p_client_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Für diesen Mandanten ist kein Rechnungs-Branding hinterlegt. Bitte zuerst unter Einstellungen anlegen.';
  END IF;

  v_jahr := EXTRACT(YEAR FROM COALESCE(p_datum, CURRENT_DATE))::INT;

  -- Jährlicher Neustart nur, wenn das Jahr auch in der Nummer steht.
  v_zaehljahr := CASE
    WHEN COALESCE(v_suffix, '') LIKE '%{JJ}%'
      OR COALESCE(v_suffix, '') LIKE '%{JJJJ}%'
    THEN v_jahr
    ELSE 0
  END;

  -- Atomar: INSERT ... ON CONFLICT DO UPDATE sperrt die Zeile und
  -- liefert die vergebene Nummer zurück. Kein Read-Modify-Write.
  INSERT INTO invoice_counters (client_id, jahr, next_nr)
  VALUES (p_client_id, v_zaehljahr, 2)
  ON CONFLICT (client_id, jahr) DO UPDATE
    SET next_nr    = invoice_counters.next_nr + 1,
        updated_at = NOW()
  RETURNING next_nr - 1 INTO v_nr;

  -- client_branding.invoice_next_nr nur noch als Anzeigewert nachziehen
  UPDATE client_branding
     SET invoice_next_nr = v_nr + 1
   WHERE client_id = p_client_id;

  RETURN rechnungsnummer_formatieren(v_prefix, v_nr, v_digits, v_suffix, v_jahr);
END;
$$;
REVOKE ALL ON FUNCTION rechnungsnummer_vergeben_intern(uuid, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION naechste_rechnungsnummer(p_client_id uuid, p_datum date)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM client_memberships
    WHERE client_id = p_client_id AND user_id = auth.uid()
  ) AND NOT is_superadmin() THEN
    RAISE EXCEPTION 'Keine Berechtigung für diesen Mandanten.';
  END IF;

  RETURN rechnungsnummer_vergeben_intern(p_client_id, p_datum);
END;
$$;

-- 5. Platzhalter im Positionstext ---------------------------------
CREATE OR REPLACE FUNCTION dauerauftrag_text(p_text text, p_datum date)
RETURNS text LANGUAGE sql IMMUTABLE
SET search_path = public, pg_temp AS $$
  WITH m AS (
    SELECT ARRAY['Jänner','Februar','März','April','Mai','Juni','Juli',
                 'August','September','Oktober','November','Dezember'] AS namen,
           (p_datum - INTERVAL '1 month')::date AS vor
  )
  SELECT replace(replace(replace(replace(replace(p_text,
           '{VORMONAT_JAHR}', EXTRACT(YEAR FROM m.vor)::int::text),
           '{VORMONAT}',      m.namen[EXTRACT(MONTH FROM m.vor)::int]),
           '{MONAT}',         m.namen[EXTRACT(MONTH FROM p_datum)::int]),
           '{QUARTAL}',       'Q' || EXTRACT(QUARTER FROM p_datum)::int::text),
           '{JAHR}',          EXTRACT(YEAR FROM p_datum)::int::text)
  FROM m;
$$;
REVOKE ALL ON FUNCTION dauerauftrag_text(text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION dauerauftrag_text(text, date) TO authenticated, service_role;

-- 6. Tageslauf ----------------------------------------------------
CREATE OR REPLACE FUNCTION process_recurring_transactions()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  rec        RECORD;
  v_vat      NUMERIC(12,2);
  v_gross    NUMERIC(12,2);
  v_next     DATE;
  v_tx_id    UUID;
  v_inv_id   UUID;
  v_nr       TEXT;
  v_text     TEXT;
  v_kunde    RECORD;
  v_fehler   TEXT;
BEGIN
  FOR rec IN
    SELECT * FROM recurring_transactions
    WHERE is_active = TRUE
      AND next_run_date <= CURRENT_DATE
    ORDER BY client_id, next_run_date, created_at
  LOOP
    -- Jeder Auftrag in seinem eigenen Sicherungspunkt: ein Fehler
    -- (gesperrter Monat, fehlendes Branding …) rollt nur diesen einen
    -- Auftrag zurück – samt gezogener Rechnungsnummer.
    BEGIN
      v_tx_id  := NULL;
      v_inv_id := NULL;

      IF rec.end_date IS NOT NULL AND rec.next_run_date > rec.end_date THEN
        UPDATE recurring_transactions SET is_active = FALSE WHERE id = rec.id;
        CONTINUE;
      END IF;

      v_vat   := ROUND(rec.amount_net * rec.vat_rate / 100.0, 2);
      v_gross := rec.amount_net + v_vat;

      IF rec.mode = 'invoice' THEN
        SELECT name, contact_person, payment_days INTO v_kunde
        FROM customers WHERE id = rec.customer_id;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Der Kunde des Dauerauftrags existiert nicht mehr.';
        END IF;

        v_text := dauerauftrag_text(
          COALESCE(NULLIF(btrim(rec.item_text), ''), rec.name), rec.next_run_date);
        -- Rechnungsdatum ist der Tag der Ausstellung, damit die
        -- Nummern auch bei einem nachgeholten Termin fortlaufend bleiben.
        v_nr := rechnungsnummer_vergeben_intern(rec.client_id, CURRENT_DATE);

        INSERT INTO invoices (
          client_id, customer_id, contact_person, recurring_id,
          invoice_number, invoice_date, due_date, status,
          items, total_net, total_vat, total_gross
        ) VALUES (
          rec.client_id, rec.customer_id, v_kunde.contact_person, rec.id,
          v_nr, CURRENT_DATE, CURRENT_DATE + COALESCE(v_kunde.payment_days, 14), 'open',
          jsonb_build_array(jsonb_build_object(
            'description',  v_text,
            'quantity',     1,
            'unit',         'Pauschale',
            'unit_price',   rec.amount_net,
            'vat_rate',     rec.vat_rate,
            'amount_net',   rec.amount_net,
            'amount_vat',   v_vat,
            'amount_gross', v_gross,
            'berater',      '',
            'leistung_von', NULL,
            'leistung_bis', NULL
          )),
          rec.amount_net, v_vat, v_gross
        )
        RETURNING id INTO v_inv_id;
      ELSE
        INSERT INTO transactions (
          client_id, category_id, recurring_id, supplier_id,
          type, amount_net, vat_rate, vat_amount,
          booking_date, description
        ) VALUES (
          rec.client_id, rec.category_id, rec.id, rec.supplier_id,
          rec.type, rec.amount_net, rec.vat_rate, v_vat,
          rec.next_run_date,
          'Dauerauftrag: ' || rec.name
        )
        RETURNING id INTO v_tx_id;
      END IF;

      v_next := CASE rec.interval
        WHEN 'monthly'     THEN (rec.next_run_date + INTERVAL '1 month')::DATE
        WHEN 'quarterly'   THEN (rec.next_run_date + INTERVAL '3 months')::DATE
        WHEN 'semi-annual' THEN (rec.next_run_date + INTERVAL '6 months')::DATE
        WHEN 'annual'      THEN (rec.next_run_date + INTERVAL '1 year')::DATE
      END;

      UPDATE recurring_transactions
         SET next_run_date = v_next,
             is_active     = (rec.end_date IS NULL OR v_next <= rec.end_date)
       WHERE id = rec.id;

      INSERT INTO recurring_runs (recurring_id, client_id, run_date, status, transaction_id, invoice_id, message)
      VALUES (rec.id, rec.client_id, rec.next_run_date, 'ok', v_tx_id, v_inv_id, NULL)
      ON CONFLICT (recurring_id, run_date) DO UPDATE
        SET status = 'ok', transaction_id = EXCLUDED.transaction_id,
            invoice_id = EXCLUDED.invoice_id, message = NULL, updated_at = now();

    EXCEPTION WHEN OTHERS THEN
      v_fehler := SQLERRM;
      INSERT INTO recurring_runs (recurring_id, client_id, run_date, status, message)
      VALUES (rec.id, rec.client_id, rec.next_run_date, 'error', v_fehler)
      ON CONFLICT (recurring_id, run_date) DO UPDATE
        SET status = 'error', message = EXCLUDED.message, updated_at = now();
    END;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION process_recurring_transactions() FROM PUBLIC, anon, authenticated;
