-- Krikbuzz Live: live cricket feature extensions
-- Additive and rerunnable migration.

ALTER TABLE balls
    ADD COLUMN IF NOT EXISTS extra_kind VARCHAR(20),
    ADD COLUMN IF NOT EXISTS byes INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS leg_byes INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS wides INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS no_balls INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS penalty_runs INTEGER NOT NULL DEFAULT 0;

ALTER TABLE match_events
    ADD COLUMN IF NOT EXISTS event_key TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.balls'::regclass
          AND conname = 'balls_extra_kind_check'
    ) THEN
        ALTER TABLE public.balls
            ADD CONSTRAINT balls_extra_kind_check
            CHECK (
                extra_kind IS NULL OR
                extra_kind IN ('wide', 'no_ball', 'bye', 'leg_bye', 'penalty')
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.balls'::regclass
          AND conname = 'balls_extras_breakdown_check'
    ) THEN
        ALTER TABLE public.balls
            ADD CONSTRAINT balls_extras_breakdown_check
            CHECK (
                byes >= 0 AND leg_byes >= 0 AND wides >= 0
                AND no_balls >= 0 AND penalty_runs >= 0
            );
    END IF;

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
                'partnership'
            )
        );
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_match_events_unique_key
    ON match_events(match_id, event_key)
    WHERE event_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_achievements (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    achievement_key VARCHAR(40) NOT NULL,
    earned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, achievement_key)
);

CREATE INDEX IF NOT EXISTS idx_balls_scorecard
    ON balls(match_id, innings_number, seq);

CREATE INDEX IF NOT EXISTS idx_balls_player_stats
    ON balls(match_id, innings_number, striker_id, bowler_id);

CREATE INDEX IF NOT EXISTS idx_predictions_history
    ON predictions(user_id, match_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_match_role
    ON chat_messages(match_id, user_id, created_at DESC);
