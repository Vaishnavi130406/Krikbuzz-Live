# Krikbuzz Live — System Architecture

## 1. Overview

Krikbuzz Live is a real-time cricket application built as an npm-workspaces monorepo. It combines a React frontend, a Node.js API, PostgreSQL persistence, WebSocket updates and selected Groq-powered AI capabilities.

## 2. High-Level Components

### Frontend
- React 19 and TypeScript.
- Vite development and production build tooling.
- Responsive cricket dashboard and match views.
- HTTP communication with the backend.
- WebSocket connection for real-time events.
- Browser-supported voice input.

### Backend
- Node.js, Express and TypeScript.
- REST API for authentication, matches, predictions, chat and administration.
- JWT-based authentication.
- Role-based authorization.
- Zod request validation.
- WebSocket live event hub.
- Demo match simulator.

### Database
- PostgreSQL stores application and match data.
- SQL migrations define the database schema.
- Ball deliveries are persisted with sequence information.
- API endpoints support retrieval of missed deliveries.

### AI Integration
- Groq is used for selected AI-assisted functionality.
- Commentary generation uses match delivery context.
- Deterministic commentary provides a baseline.
- Ask Match constructs answers using recorded match information.
- Chat moderation checks submitted messages before acceptance.

## 3. Request and Data Flow

1. A user opens the React application.
2. The frontend retrieves match and account information through REST APIs.
3. The backend validates requests and checks authentication where required.
4. PostgreSQL stores and retrieves persistent application data.
5. Match updates are published through the WebSocket hub.
6. The frontend processes incoming events and updates the visible match state.
7. AI-assisted services provide selected commentary, match answers and moderation.

## 4. Real-Time Delivery

The WebSocket endpoint is:

`/ws?matchId=MATCH_ID&since=SEQUENCE`

The client supplies a match ID and the last sequence it has processed.

The server supports replay of missed deliveries and subsequent live delivery events. Sequence information helps clients maintain ordered updates.

The current WebSocket hub uses process-local connections. Redis-based cross-instance broadcasting is not implemented.

## 5. Match Simulation

A controlled demo simulator advances demo match deliveries automatically.

The simulator persists match progress, allowing the API to expose updated scores and delivery history.

The simulator is intended for demonstration and development rather than as a production cricket data provider.

## 6. Authentication and Security

- Passwords are hashed using bcrypt.
- JWTs protect authenticated routes.
- Authorization roles are checked server-side.
- Request payloads are validated.
- Chat moderation and rate limiting help protect community interactions.
- Environment secrets are kept outside source control.

## 7. Predictions and Community

Users can submit over-based predictions and view leaderboard information.

Community chat supports message retrieval and submission. Server-side moderation checks submitted content before acceptance.

## 8. Deployment

The application is deployed using Render.

- Frontend: https://krikbuzz-web-dpe5.onrender.com
- Backend: https://krikbuzz-api-7fe6.onrender.com
- Database: Render PostgreSQL

Production secrets are configured through deployment environment settings.

## 9. Testing and Verification

The project includes API tests using Vitest.

Build and verification activities include:
- API TypeScript build.
- Frontend production build.
- API unit tests.
- Frontend linting.
- Backend health and database connectivity.
- HTTP delivery history and replay.
- WebSocket replay and live delivery checks.
- Basic chat moderation checks.

These checks do not establish full load capacity, strict latency guarantees or multi-instance reliability.

## 10. Known Limitations and Future Work

- Add Redis Pub/Sub for multi-instance WebSocket broadcasting.
- Add and verify AI-generated innings summaries.
- Perform sustained concurrent-client and load testing.
- Verify strict delivery latency targets under load.
- Expand mobile-device and accessibility testing.
- Evaluate offline support and push notifications.
- Integrate an authoritative external cricket data provider for production live scores.
