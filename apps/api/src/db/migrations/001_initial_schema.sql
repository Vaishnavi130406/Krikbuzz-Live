CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role VARCHAR(10) NOT NULL DEFAULT 'fan'
        CHECK (role IN ('fan', 'admin')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    home_team VARCHAR(100) NOT NULL,
    away_team VARCHAR(100) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'live'
        CHECK (status IN ('scheduled', 'live', 'completed')),
    current_innings INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS innings (
    id BIGSERIAL PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id),
    innings_number INTEGER NOT NULL CHECK (innings_number > 0),
    batting_team VARCHAR(100) NOT NULL,
    total_runs INTEGER NOT NULL DEFAULT 0 CHECK (total_runs >= 0),
    wickets INTEGER NOT NULL DEFAULT 0 CHECK (wickets >= 0),
    legal_balls INTEGER NOT NULL DEFAULT 0 CHECK (legal_balls >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (match_id, innings_number)
);

CREATE TABLE IF NOT EXISTS balls (
    id BIGSERIAL PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id),
    innings_number INTEGER NOT NULL,
    seq BIGINT NOT NULL CHECK (seq > 0),
    over_number INTEGER NOT NULL CHECK (over_number >= 0),
    ball_in_over INTEGER NOT NULL CHECK (ball_in_over > 0),
    legal_delivery BOOLEAN NOT NULL DEFAULT TRUE,
    batter_runs INTEGER NOT NULL DEFAULT 0 CHECK (batter_runs >= 0),
    extras INTEGER NOT NULL DEFAULT 0 CHECK (extras >= 0),
    total_runs INTEGER NOT NULL DEFAULT 0 CHECK (total_runs >= 0),
    wicket BOOLEAN NOT NULL DEFAULT FALSE,
    commentary TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (match_id, seq),
    FOREIGN KEY (match_id, innings_number)
        REFERENCES innings(match_id, innings_number)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq
    ON balls(match_id, seq);

CREATE INDEX IF NOT EXISTS idx_balls_innings_over
    ON balls(match_id, innings_number, over_number);

CREATE TABLE IF NOT EXISTS predictions (
    id BIGSERIAL PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id),
    user_id UUID NOT NULL REFERENCES users(id),
    innings_number INTEGER NOT NULL,
    over_number INTEGER NOT NULL CHECK (over_number >= 0),
    bucket VARCHAR(5) NOT NULL
        CHECK (bucket IN ('0-5', '6-10', '11+')),
    points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
    scored BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (match_id, user_id, innings_number, over_number)
);

CREATE INDEX IF NOT EXISTS idx_predictions_leaderboard
    ON predictions(match_id, points DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
    id BIGSERIAL PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id),
    user_id UUID NOT NULL REFERENCES users(id),
    text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_match_created
    ON chat_messages(match_id, created_at DESC);
