BEGIN;

CREATE FUNCTION "enforce_bookable_event"() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
DECLARE
    event_deleted_at TIMESTAMPTZ;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW."event_id" = OLD."event_id" THEN
        RETURN NEW;
    END IF;

    -- Hold a row lock through commit so an event cannot be deleted mid-booking.
    SELECT "deleted_at" INTO event_deleted_at
    FROM "events"
    WHERE "id" = NEW."event_id"
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cannot book a missing event.'
            USING ERRCODE = 'foreign_key_violation', CONSTRAINT = 'bookings_event_id_fkey';
    END IF;

    IF event_deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'Cannot book a deleted event.'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'bookings_active_event';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER "bookings_require_active_event"
AFTER INSERT OR UPDATE OF "event_id" ON "bookings"
FOR EACH ROW EXECUTE FUNCTION "enforce_bookable_event"();

COMMIT;
