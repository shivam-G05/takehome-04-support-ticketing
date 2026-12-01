-- History you cannot rewrite: the timeline (ticket_events) and the replies it
-- points to can only ever be inserted. Enforced here, not only by "there is no
-- edit endpoint", so a bug or a future endpoint can't break it either.
--
-- Limit: the table owner could still disable these triggers by hand. They
-- protect against application code, not against someone with DDL rights.
CREATE FUNCTION forbid_history_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation',
          HINT = 'Ticket history and replies can only be added to, never edited or deleted.';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER ticket_events_no_update_delete
  BEFORE UPDATE OR DELETE ON ticket_events
  FOR EACH ROW EXECUTE FUNCTION forbid_history_change();
--> statement-breakpoint
CREATE TRIGGER ticket_events_no_truncate
  BEFORE TRUNCATE ON ticket_events
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_history_change();
--> statement-breakpoint
CREATE TRIGGER replies_no_update_delete
  BEFORE UPDATE OR DELETE ON replies
  FOR EACH ROW EXECUTE FUNCTION forbid_history_change();
--> statement-breakpoint
CREATE TRIGGER replies_no_truncate
  BEFORE TRUNCATE ON replies
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_history_change();
