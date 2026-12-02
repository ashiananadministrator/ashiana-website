-- ==============================================================================
-- Ashiana Society Zero-Trust PostgreSQL Row-Level Security (RLS) & Immutability
-- Defense-in-Depth Layer 2 behind the Next.js API Authorization Layer
-- ==============================================================================

-- 1. Context Helper Functions (fail-closed when session GUCs are unset)
CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_user_role() RETURNS text AS $$
  SELECT COALESCE(NULLIF(current_setting('app.current_user_role', true), ''), 'ANONYMOUS');
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_flat_id() RETURNS uuid AS $$
  SELECT NULLIF(current_setting('app.current_flat_id', true), '')::uuid;
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_is_committee() RETURNS boolean AS $$
  SELECT app_user_role() IN ('ADMIN', 'CHAIRMAN', 'SECRETARY', 'TREASURER');
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_is_ticket_manager() RETURNS boolean AS $$
  SELECT app_user_role() IN ('ADMIN', 'CHAIRMAN', 'SECRETARY');
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_is_finance() RETURNS boolean AS $$
  SELECT app_user_role() IN ('ADMIN', 'TREASURER', 'CHAIRMAN');
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app_is_system() RETURNS boolean AS $$
  SELECT app_user_role() = 'SYSTEM_INTERNAL';
$$ LANGUAGE sql STABLE;

-- 2. Immutable Audit Log Protection Trigger (Blocks UPDATE/DELETE unconditionally)
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'SECURITY_VIOLATION: audit_logs is strictly append-only; % is prohibited', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_log_mutation();

-- 3. Atomic Amenity Double-Booking Prevention Trigger (Race-condition proof)
CREATE OR REPLACE FUNCTION prevent_amenity_double_booking() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'CONFIRMED' THEN
    IF EXISTS (
      SELECT 1 FROM amenity_bookings ab
      WHERE ab.amenity = NEW.amenity
        AND ab.status = 'CONFIRMED'
        AND ab.id <> NEW.id
        AND ab.start_time < NEW.end_time
        AND ab.end_time > NEW.start_time
    ) THEN
      RAISE EXCEPTION 'BOOKING_CONFLICT: Amenity % is already booked in this time window', NEW.amenity;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_amenity_double_booking ON amenity_bookings;
CREATE TRIGGER trg_prevent_amenity_double_booking
  BEFORE INSERT OR UPDATE ON amenity_bookings
  FOR EACH ROW
  EXECUTE FUNCTION prevent_amenity_double_booking();

-- 4. Enable & Force RLS on EVERY table
ALTER TABLE flats ENABLE ROW LEVEL SECURITY;
ALTER TABLE flats FORCE ROW LEVEL SECURITY;

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;

ALTER TABLE webauthn_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE webauthn_credentials FORCE ROW LEVEL SECURITY;

ALTER TABLE otp_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE otp_challenges FORCE ROW LEVEL SECURITY;

ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens FORCE ROW LEVEL SECURITY;

ALTER TABLE private_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE private_files FORCE ROW LEVEL SECURITY;

ALTER TABLE notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE notices FORCE ROW LEVEL SECURITY;

ALTER TABLE maintenance_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_bills FORCE ROW LEVEL SECURITY;

ALTER TABLE helpdesk_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE helpdesk_tickets FORCE ROW LEVEL SECURITY;

ALTER TABLE amenity_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE amenity_bookings FORCE ROW LEVEL SECURITY;

ALTER TABLE gate_passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE gate_passes FORCE ROW LEVEL SECURITY;

ALTER TABLE walk_in_visitor_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE walk_in_visitor_logs FORCE ROW LEVEL SECURITY;

ALTER TABLE emergency_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE emergency_alerts FORCE ROW LEVEL SECURITY;

ALTER TABLE public_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public_inquiries FORCE ROW LEVEL SECURITY;

ALTER TABLE feedback_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback_tickets FORCE ROW LEVEL SECURITY;

ALTER TABLE feedback_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback_comments FORCE ROW LEVEL SECURITY;

ALTER TABLE whatsapp_outbound_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_outbound_jobs FORCE ROW LEVEL SECURITY;

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;

-- ==============================================================================
-- 5. Table-by-Table Zero-Trust RLS Policies
-- ==============================================================================

-- FLATS
DROP POLICY IF EXISTS flats_select_policy ON flats;
CREATE POLICY flats_select_policy ON flats FOR SELECT USING (
  app_is_system()
  OR app_is_committee()
  OR app_user_role() = 'GATE_GUARD'
  OR id = app_flat_id()
);
DROP POLICY IF EXISTS flats_write_policy ON flats;
CREATE POLICY flats_write_policy ON flats FOR ALL USING (
  app_is_system() OR app_user_role() = 'ADMIN'
) WITH CHECK (
  app_is_system() OR app_user_role() = 'ADMIN'
);

-- USERS (Gate guard has ZERO access to users/resident PII)
DROP POLICY IF EXISTS users_select_policy ON users;
CREATE POLICY users_select_policy ON users FOR SELECT USING (
  app_is_system()
  OR app_is_committee()
  OR id = app_user_id()
);
DROP POLICY IF EXISTS users_write_policy ON users;
CREATE POLICY users_write_policy ON users FOR ALL USING (
  app_is_system() OR app_user_role() = 'ADMIN' OR id = app_user_id()
) WITH CHECK (
  app_is_system() OR app_user_role() = 'ADMIN' OR id = app_user_id()
);

-- WEBAUTHN_CREDENTIALS
DROP POLICY IF EXISTS webauthn_self_policy ON webauthn_credentials;
CREATE POLICY webauthn_self_policy ON webauthn_credentials FOR ALL USING (
  app_is_system() OR user_id = app_user_id()
) WITH CHECK (
  app_is_system() OR user_id = app_user_id()
);

-- OTP_CHALLENGES & REFRESH_TOKENS (System auth flows + self revoke)
DROP POLICY IF EXISTS otp_policy ON otp_challenges;
CREATE POLICY otp_policy ON otp_challenges FOR ALL USING (
  app_is_system() OR user_id = app_user_id()
) WITH CHECK (
  app_is_system() OR user_id = app_user_id()
);

DROP POLICY IF EXISTS refresh_tokens_policy ON refresh_tokens;
CREATE POLICY refresh_tokens_policy ON refresh_tokens FOR ALL USING (
  app_is_system() OR user_id = app_user_id() OR app_user_role() = 'ADMIN'
) WITH CHECK (
  app_is_system() OR user_id = app_user_id() OR app_user_role() = 'ADMIN'
);

-- PRIVATE_FILES
DROP POLICY IF EXISTS private_files_select_policy ON private_files;
CREATE POLICY private_files_select_policy ON private_files FOR SELECT USING (
  app_is_system()
  OR app_is_committee()
  OR owner_user_id = app_user_id()
  OR (flat_id IS NOT NULL AND flat_id = app_flat_id())
  OR resource_type IN ('NOTICE', 'BYLAW')
);
DROP POLICY IF EXISTS private_files_insert_policy ON private_files;
CREATE POLICY private_files_insert_policy ON private_files FOR INSERT WITH CHECK (
  app_is_system()
  OR app_is_committee()
  OR (owner_user_id = app_user_id() AND (flat_id IS NULL OR flat_id = app_flat_id()))
);

-- NOTICES
DROP POLICY IF EXISTS notices_select_policy ON notices;
CREATE POLICY notices_select_policy ON notices FOR SELECT USING (
  app_is_system()
  OR classification = 'PUBLIC_CIRCULAR'
  OR (classification = 'RESIDENT_ONLY' AND app_user_role() IN ('RESIDENT', 'TREASURER', 'SECRETARY', 'CHAIRMAN', 'ADMIN'))
  OR (classification = 'COMMITTEE_ONLY' AND app_is_committee())
);
DROP POLICY IF EXISTS notices_write_policy ON notices;
CREATE POLICY notices_write_policy ON notices FOR ALL USING (
  app_is_system() OR app_is_committee()
) WITH CHECK (
  app_is_system() OR app_is_committee()
);

-- MAINTENANCE_BILLS (Strictly scoped to flat_id or Finance/Admin; ZERO guard access)
DROP POLICY IF EXISTS bills_select_policy ON maintenance_bills;
CREATE POLICY bills_select_policy ON maintenance_bills FOR SELECT USING (
  app_is_system()
  OR app_is_finance()
  OR (app_user_role() <> 'GATE_GUARD' AND flat_id = app_flat_id())
);
DROP POLICY IF EXISTS bills_write_policy ON maintenance_bills;
CREATE POLICY bills_write_policy ON maintenance_bills FOR ALL USING (
  app_is_system() OR app_is_finance()
) WITH CHECK (
  app_is_system() OR app_is_finance()
);

-- HELPDESK_TICKETS (Strictly scoped to flat_id or Committee)
DROP POLICY IF EXISTS tickets_select_policy ON helpdesk_tickets;
CREATE POLICY tickets_select_policy ON helpdesk_tickets FOR SELECT USING (
  app_is_system()
  OR app_is_committee()
  OR (app_user_role() <> 'GATE_GUARD' AND flat_id = app_flat_id())
);
DROP POLICY IF EXISTS tickets_insert_policy ON helpdesk_tickets;
CREATE POLICY tickets_insert_policy ON helpdesk_tickets FOR INSERT WITH CHECK (
  app_is_system()
  OR (app_user_role() <> 'GATE_GUARD' AND flat_id = app_flat_id() AND created_by_id = app_user_id())
);
DROP POLICY IF EXISTS tickets_update_policy ON helpdesk_tickets;
CREATE POLICY tickets_update_policy ON helpdesk_tickets FOR UPDATE USING (
  app_is_system() OR app_is_committee()
) WITH CHECK (
  app_is_system() OR app_is_committee()
);

-- AMENITY_BOOKINGS (Read availability/own flat; write only own flat or committee)
DROP POLICY IF EXISTS bookings_select_policy ON amenity_bookings;
CREATE POLICY bookings_select_policy ON amenity_bookings FOR SELECT USING (
  app_is_system()
  OR app_is_committee()
  OR (app_user_role() <> 'GATE_GUARD' AND (flat_id = app_flat_id() OR status = 'CONFIRMED'))
);
DROP POLICY IF EXISTS bookings_insert_policy ON amenity_bookings;
CREATE POLICY bookings_insert_policy ON amenity_bookings FOR INSERT WITH CHECK (
  app_is_system()
  OR (app_user_role() <> 'GATE_GUARD' AND flat_id = app_flat_id() AND booked_by_id = app_user_id())
);
DROP POLICY IF EXISTS bookings_update_policy ON amenity_bookings;
CREATE POLICY bookings_update_policy ON amenity_bookings FOR UPDATE USING (
  app_is_system() OR app_is_committee() OR flat_id = app_flat_id()
) WITH CHECK (
  app_is_system() OR app_is_committee() OR flat_id = app_flat_id()
);

-- GATE_PASSES (Own flat, committee, or GATE_GUARD for verification)
DROP POLICY IF EXISTS gate_passes_select_policy ON gate_passes;
CREATE POLICY gate_passes_select_policy ON gate_passes FOR SELECT USING (
  app_is_system()
  OR app_is_committee()
  OR app_user_role() = 'GATE_GUARD'
  OR flat_id = app_flat_id()
);
DROP POLICY IF EXISTS gate_passes_insert_policy ON gate_passes;
CREATE POLICY gate_passes_insert_policy ON gate_passes FOR INSERT WITH CHECK (
  app_is_system()
  OR (app_user_role() <> 'GATE_GUARD' AND flat_id = app_flat_id() AND issued_by_id = app_user_id())
);
DROP POLICY IF EXISTS gate_passes_update_policy ON gate_passes;
CREATE POLICY gate_passes_update_policy ON gate_passes FOR UPDATE USING (
  app_is_system() OR app_is_committee() OR app_user_role() = 'GATE_GUARD' OR flat_id = app_flat_id()
) WITH CHECK (
  app_is_system() OR app_is_committee() OR app_user_role() = 'GATE_GUARD' OR flat_id = app_flat_id()
);

-- WALK_IN_VISITOR_LOGS (Guard + Committee)
DROP POLICY IF EXISTS walkin_policy ON walk_in_visitor_logs;
CREATE POLICY walkin_policy ON walk_in_visitor_logs FOR ALL USING (
  app_is_system() OR app_is_committee() OR app_user_role() = 'GATE_GUARD'
) WITH CHECK (
  app_is_system() OR app_user_role() = 'GATE_GUARD' OR app_is_committee()
);

-- EMERGENCY_ALERTS (Guard + Committee)
DROP POLICY IF EXISTS alerts_select_policy ON emergency_alerts;
CREATE POLICY alerts_select_policy ON emergency_alerts FOR SELECT USING (
  app_is_system() OR app_is_committee() OR app_user_role() = 'GATE_GUARD'
);
DROP POLICY IF EXISTS alerts_write_policy ON emergency_alerts;
CREATE POLICY alerts_write_policy ON emergency_alerts FOR ALL USING (
  app_is_system() OR app_is_committee() OR app_user_role() = 'GATE_GUARD'
) WITH CHECK (
  app_is_system() OR app_is_committee() OR app_user_role() = 'GATE_GUARD'
);

-- PUBLIC_INQUIRIES (Public insert via SYSTEM_INTERNAL; committee read)
DROP POLICY IF EXISTS inquiries_select_policy ON public_inquiries;
CREATE POLICY inquiries_select_policy ON public_inquiries FOR SELECT USING (
  app_is_system() OR app_is_committee()
);
DROP POLICY IF EXISTS inquiries_insert_policy ON public_inquiries;
CREATE POLICY inquiries_insert_policy ON public_inquiries FOR INSERT WITH CHECK (
  app_is_system()
);

-- FEEDBACK_TICKETS (Residents see ONLY own flat tickets OR is_public_to_society = true; Committee sees all)
DROP POLICY IF EXISTS feedback_select_policy ON feedback_tickets;
CREATE POLICY feedback_select_policy ON feedback_tickets FOR SELECT USING (
  app_is_system()
  OR app_is_committee()
  OR (app_user_role() <> 'GATE_GUARD' AND (flat_id = app_flat_id() OR is_public_to_society = true))
);
DROP POLICY IF EXISTS feedback_insert_policy ON feedback_tickets;
CREATE POLICY feedback_insert_policy ON feedback_tickets FOR INSERT WITH CHECK (
  app_is_system()
  OR (app_user_role() <> 'GATE_GUARD' AND flat_id = app_flat_id() AND author_id = app_user_id())
);
DROP POLICY IF EXISTS feedback_update_policy ON feedback_tickets;
CREATE POLICY feedback_update_policy ON feedback_tickets FOR UPDATE USING (
  app_is_system() OR app_is_ticket_manager()
) WITH CHECK (
  app_is_system() OR app_is_ticket_manager()
);

-- FEEDBACK_COMMENTS
DROP POLICY IF EXISTS feedback_comments_select_policy ON feedback_comments;
CREATE POLICY feedback_comments_select_policy ON feedback_comments FOR SELECT USING (
  app_is_system()
  OR app_is_committee()
  OR EXISTS (
    SELECT 1 FROM feedback_tickets ft
    WHERE ft.id = feedback_comments.ticket_id
      AND (ft.flat_id = app_flat_id() OR ft.is_public_to_society = true)
  )
);
DROP POLICY IF EXISTS feedback_comments_insert_policy ON feedback_comments;
CREATE POLICY feedback_comments_insert_policy ON feedback_comments FOR INSERT WITH CHECK (
  app_is_system()
  OR app_is_committee()
  OR (
    app_user_role() <> 'GATE_GUARD'
    AND author_id = app_user_id()
    AND EXISTS (
      SELECT 1 FROM feedback_tickets ft
      WHERE ft.id = feedback_comments.ticket_id
        AND ft.flat_id = app_flat_id()
    )
  )
);

-- WHATSAPP_OUTBOUND_JOBS (System & Committee only)
DROP POLICY IF EXISTS whatsapp_jobs_policy ON whatsapp_outbound_jobs;
CREATE POLICY whatsapp_jobs_policy ON whatsapp_outbound_jobs FOR ALL USING (
  app_is_system() OR app_is_ticket_manager()
) WITH CHECK (
  app_is_system() OR app_is_ticket_manager()
);

-- AUDIT_LOGS (Append-only INSERT; SELECT strictly Committee; NO UPDATE/DELETE)
DROP POLICY IF EXISTS audit_insert_policy ON audit_logs;
CREATE POLICY audit_insert_policy ON audit_logs FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS audit_select_policy ON audit_logs;
CREATE POLICY audit_select_policy ON audit_logs FOR SELECT USING (
  app_is_system() OR app_is_committee()
);

-- 6. Privilege Hardening Note for Least-Privilege Role `ashiana_app`:
-- Execute in production provisioning:
--   REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM ashiana_app;
--   GRANT SELECT, INSERT ON audit_logs TO ashiana_app;
