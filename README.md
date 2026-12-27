# Krikbuzz Live

A mobile-first real-time cricket application featuring live scores, ball-by-ball updates, predictions, leaderboards, community chat and an AI-powered match assistant.

## Features
- Live cricket scoreboard and match information.
- Persistent ball-by-ball delivery feed.
- WebSocket replay and live delivery updates.
- Over-based fan predictions and leaderboard.
- Community chat with server-side moderation.
- Groq-assisted commentary and grounded Ask Match.
- Browser-supported voice input.
- Automatically progressing demo matches.
- Fan and administrator roles.

## Technology Stack
- Frontend: React 19, TypeScript, Vite.
- Backend: Node.js, Express, TypeScript.
- Database: PostgreSQL.
- Realtime: WebSocket (ws).
- Authentication: JWT and bcrypt.
- Validation: Zod.
- AI: Groq API.
- Testing: Vitest.
- Monorepo: npm workspaces.

## Local Setup

Requirements: Node.js, npm, PostgreSQL.

Install dependencies:

    npm install

Configure `apps/api/.env` using `apps/api/.env.example`.

Required environment variables:
- PORT
- WEB_ORIGIN
- DATABASE_URL
- JWT_SECRET
- GROQ_API_KEY
- GROQ_MODEL

Apply SQL migrations in `apps/api/src/db/migrations/` in numerical order.

Start the application:

    npm run dev

Frontend: http://localhost:5173
Backend: http://localhost:8000
Health: http://localhost:8000/api/health

## Available Commands

| Command | Description |
|---|---|
| npm run dev | Start frontend and backend |
| npm run dev:api | Start backend |
| npm run dev:web | Start frontend |
| npm run build | Build all workspaces |
| npm run test -w apps/api | Run API tests |
| npm run lint -w apps/web | Lint frontend |

## API Endpoints

### Authentication
- GET /api/health
- POST /api/auth/signup
- POST /api/auth/login
- GET /api/auth/me

### Matches
- GET /api/matches
- GET /api/matches/:id/balls?since=0
- GET /api/matches/:id/scorecard
- GET /api/matches/:id/timeline
- GET /api/matches/:id/shots
- GET /api/matches/:id/probability

### Predictions
- GET /api/matches/:id/predictions
- POST /api/matches/:id/predictions
- GET /api/matches/:id/leaderboard

### Community and AI
- GET /api/matches/:id/chat
- POST /api/matches/:id/chat
- POST /api/matches/:id/ask

### Administration
- POST /api/matches/:id/simulate

Administrative simulation requires administrator authorization.

## WebSocket

Connect using:

    ws://localhost:8000/ws?matchId=MATCH_ID&since=SEQUENCE

Use `wss://` in production.

Supported events:
- ball
- chat
- commentary

Ball events carry sequence information for ordered processing and replay.

## AI Behavior

Krikbuzz Live integrates Groq for selected AI-assisted functionality.

- Commentary generation uses delivery information.
- Deterministic commentary provides a baseline.
- Generated commentary is asynchronous and not guaranteed for every delivery.
- Ask Match uses recorded match information to construct grounded answers.
- Chat moderation checks messages before acceptance.

## Deployment

Frontend: https://krikbuzz-web-dpe5.onrender.com
Backend: https://krikbuzz-api-7fe6.onrender.com

The application uses Render PostgreSQL.

## Security

- Passwords are hashed.
- Protected routes use JWT authentication.
- Roles are checked server-side.
- Request data is validated.
- Chat messages are moderated and rate-limited.
- Secrets must never be committed.

## Known Limitations

- Redis-based cross-instance WebSocket broadcasting is not implemented.
- A 50-client load test and strict one-second delivery SLA have not been verified.
- AI-generated innings summaries are not implemented.
- AI commentary is not guaranteed for every delivery.
- Voice input depends on browser support.
- Comprehensive mobile and accessibility testing remains outstanding.
- The WebSocket hub currently uses process-local connections.

## Production Verification

Checks performed include:
- Backend health and database connectivity.
- Frontend HTTP response.
- Live demo match progression.
- Persisted ball sequence ordering.
- HTTP missed-delivery replay.
- WebSocket replay and live delivery.
- Basic successful and blocked chat moderation.

These checks do not establish full load, security or multi-instance reliability.

## License

Specify the applicable project license before distributing under an open-source license.
