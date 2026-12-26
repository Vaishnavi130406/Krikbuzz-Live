-- Krikbuzz Live: controlled demo-cycle result persistence
-- Additive and rerunnable migration.

ALTER TABLE matches
    ADD COLUMN IF NOT EXISTS result TEXT,
    ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.match_events'::regclass
          AND conname = 'match_events_event_type_check'
    ) THEN
        ALTER TABLE public.match_events
            DROP CONSTRAINT match_events_event_type_check;
    END IF;

    ALTER TABLE public.match_events
        ADD CONSTRAINT match_events_event_type_check
        CHECK (
            event_type IN (
                'innings_start',
                'innings_end',
                'wicket',
                'boundary',
                'milestone',
                'over_complete',
                'partnership',
                'match_result'
            )
        );
END $$;
