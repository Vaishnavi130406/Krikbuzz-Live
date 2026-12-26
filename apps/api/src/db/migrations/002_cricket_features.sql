-- Krikbuzz Live: cricket feature foundation
-- Additive and rerunnable migration.
-- Existing users, matches, balls, predictions and chat are preserved.

CREATE TABLE IF NOT EXISTS match_players (
    id BIGSERIAL PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    team_name VARCHAR(100) NOT NULL,
    player_name VARCHAR(100) NOT NULL,
    batting_order INTEGER NOT NULL CHECK (batting_order BETWEEN 1 AND 11),
    role VARCHAR(20) NOT NULL DEFAULT 'batter'
        CHECK (role IN ('batter', 'all_rounder', 'bowler', 'wicket_keeper')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (match_id, team_name, batting_order),
    UNIQUE (match_id, team_name, player_name),
    UNIQUE (match_id, id)
);

ALTER TABLE balls
    ADD COLUMN IF NOT EXISTS striker_id BIGINT,
    ADD COLUMN IF NOT EXISTS non_striker_id BIGINT,
    ADD COLUMN IF NOT EXISTS bowler_id BIGINT,
    ADD COLUMN IF NOT EXISTS dismissed_player_id BIGINT,
    ADD COLUMN IF NOT EXISTS dismissal_kind VARCHAR(30),
    ADD COLUMN IF NOT EXISTS shot_x NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS shot_y NUMERIC(5,2);

ALTER TABLE innings
    ADD COLUMN IF NOT EXISTS striker_id BIGINT,
    ADD COLUMN IF NOT EXISTS non_striker_id BIGINT,
    ADD COLUMN IF NOT EXISTS current_bowler_id BIGINT,
    ADD COLUMN IF NOT EXISTS next_batter_order INTEGER NOT NULL DEFAULT 3;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.balls'::regclass
          AND conname = 'balls_striker_player_fk'
    ) THEN
        ALTER TABLE public.balls
            ADD CONSTRAINT balls_striker_player_fk
            FOREIGN KEY (match_id, striker_id)
            REFERENCES public.match_players(match_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.balls'::regclass
          AND conname = 'balls_non_striker_player_fk'
    ) THEN
        ALTER TABLE public.balls
            ADD CONSTRAINT balls_non_striker_player_fk
            FOREIGN KEY (match_id, non_striker_id)
            REFERENCES public.match_players(match_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.balls'::regclass
          AND conname = 'balls_bowler_player_fk'
    ) THEN
        ALTER TABLE public.balls
            ADD CONSTRAINT balls_bowler_player_fk
            FOREIGN KEY (match_id, bowler_id)
            REFERENCES public.match_players(match_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.balls'::regclass
          AND conname = 'balls_dismissed_player_fk'
    ) THEN
        ALTER TABLE public.balls
            ADD CONSTRAINT balls_dismissed_player_fk
            FOREIGN KEY (match_id, dismissed_player_id)
            REFERENCES public.match_players(match_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.innings'::regclass
          AND conname = 'innings_striker_player_fk'
    ) THEN
        ALTER TABLE public.innings
            ADD CONSTRAINT innings_striker_player_fk
            FOREIGN KEY (match_id, striker_id)
            REFERENCES public.match_players(match_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.innings'::regclass
          AND conname = 'innings_non_striker_player_fk'
    ) THEN
        ALTER TABLE public.innings
            ADD CONSTRAINT innings_non_striker_player_fk
            FOREIGN KEY (match_id, non_striker_id)
            REFERENCES public.match_players(match_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.innings'::regclass
          AND conname = 'innings_bowler_player_fk'
    ) THEN
        ALTER TABLE public.innings
            ADD CONSTRAINT innings_bowler_player_fk
            FOREIGN KEY (match_id, current_bowler_id)
            REFERENCES public.match_players(match_id, id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.balls'::regclass
          AND conname = 'balls_dismissal_kind_check'
    ) THEN
        ALTER TABLE public.balls
            ADD CONSTRAINT balls_dismissal_kind_check
            CHECK (
                dismissal_kind IS NULL OR
                dismissal_kind IN (
                    'bowled',
                    'caught',
                    'lbw',
                    'run_out',
                    'stumped',
                    'hit_wicket',
                    'other'
                )
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.balls'::regclass
          AND conname = 'balls_shot_x_check'
    ) THEN
        ALTER TABLE public.balls
            ADD CONSTRAINT balls_shot_x_check
            CHECK (shot_x IS NULL OR shot_x BETWEEN 0 AND 100);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.balls'::regclass
          AND conname = 'balls_shot_y_check'
    ) THEN
        ALTER TABLE public.balls
            ADD CONSTRAINT balls_shot_y_check
            CHECK (shot_y IS NULL OR shot_y BETWEEN 0 AND 100);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_match_players_team
    ON match_players(match_id, team_name, batting_order);

CREATE INDEX IF NOT EXISTS idx_balls_striker
    ON balls(match_id, innings_number, striker_id);

CREATE INDEX IF NOT EXISTS idx_balls_bowler
    ON balls(match_id, innings_number, bowler_id);

CREATE INDEX IF NOT EXISTS idx_balls_dismissed_player
    ON balls(match_id, innings_number, dismissed_player_id);

CREATE TABLE IF NOT EXISTS match_events (
    id BIGSERIAL PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    innings_number INTEGER NOT NULL,
    ball_seq BIGINT,
    event_type VARCHAR(30) NOT NULL
        CHECK (event_type IN (
            'innings_start',
            'innings_end',
            'wicket',
            'boundary',
            'milestone',
            'over_complete'
        )),
    title VARCHAR(150) NOT NULL,
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (match_id, innings_number)
        REFERENCES innings(match_id, innings_number),
    FOREIGN KEY (match_id, ball_seq)
        REFERENCES balls(match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_match_events_timeline
    ON match_events(match_id, innings_number, id DESC);
