# 🎬 Netflix AI Watch Spaces

### Watch together. Discover together. Add context with AI.

An independent full-stack prototype for collaborative movie nights. Create
authenticated Watch Spaces, synchronize host-controlled playback, chat and
see participant presence in real time, ask Gemini questions grounded in a
room timeline, and explore recommendations based on individual viewing
interactions.

<p align="center">
  <a href="https://react.dev/"><img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black"></a>
  <a href="https://vite.dev/"><img alt="Vite 8" src="https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white"></a>
  <a href="https://nodejs.org/"><img alt="Node.js" src="https://img.shields.io/badge/Node.js-JavaScript-339933?logo=nodedotjs&logoColor=white"></a>
  <a href="https://expressjs.com/"><img alt="Express 5" src="https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white"></a>
  <a href="https://socket.io/"><img alt="Socket.IO 4" src="https://img.shields.io/badge/Socket.IO-4-010101?logo=socketdotio&logoColor=white"></a>
  <a href="https://www.mongodb.com/"><img alt="MongoDB" src="https://img.shields.io/badge/MongoDB-Mongoose-47A248?logo=mongodb&logoColor=white"></a>
  <a href="https://ai.google.dev/gemini-api"><img alt="Google Gemini API" src="https://img.shields.io/badge/Google-Gemini_API-4285F4?logo=googlegemini&logoColor=white"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-green.svg"></a>
</p>

<p align="center"><strong>Independent academic full-stack project · Local prototype</strong></p>

> This project is not affiliated with, endorsed by, or sponsored by Netflix.
> Use only authorized demonstration media or content for which you have the
> necessary rights.

## Table of contents

- [Project overview](#project-overview)
- [Problem statement — why this project?](#problem-statement)
- [Project objectives](#project-objectives)
- [Implemented features](#implemented-features)
- [Technology stack](#technology-stack)
- [System architecture](#system-architecture)
- [Application workflow](#application-workflow)
- [Hybrid recommendation system](#hybrid-recommendation-system)
- [Database design](#database-design)
- [Repository structure](#repository-structure)
- [Prerequisites](#prerequisites)
- [Ubuntu installation and setup](#ubuntu-installation-and-setup)
- [Windows installation and setup](#windows-installation-and-setup)
- [Environment variables](#environment-variables)
- [REST API](#rest-api)
- [Socket.IO events](#socketio-events)
- [Testing](#testing)
- [Verified test results](#verified-test-results)
- [Screenshots](#screenshots)
- [Manual demonstration workflow](#manual-demonstration-workflow)
- [Security considerations](#security-considerations)
- [Limitations and descoped requirements](#limitations-and-descoped-requirements)
- [Future enhancements](#future-enhancements)
- [Contributors and acknowledgements](#contributors-and-acknowledgements)

## Project overview

The application has a React/Vite dashboard and a Node.js/Express backend. A
user can register or sign in, create a Watch Space, share its invite code,
join another room, and use real-time features after the server verifies room
membership.

The backend runs Express REST endpoints and Socket.IO on the same HTTP server.
MongoDB stores users, Watch Spaces, chat messages, timeline events, trivia,
titles, and user-specific viewing interactions. The frontend stores the JWT
under the `token` key in browser local storage and sends it to protected REST
routes and in the Socket.IO handshake.

The repository is an implementation in progress, not a deployed service. A
local MongoDB database and (for AI features) Gemini credentials must be
configured by each developer.

## Problem statement

Remote group viewing often requires participants to coordinate playback
manually while discussing the same content in a separate application. That
fragmented experience can make it harder to stay synchronized, follow who is
in the room, and ask questions about a scene without losing context.

| Challenge | Implemented response |
|---|---|
| Participants drift to different playback positions | Host-controlled, server-synchronized playback |
| Conversation happens in a separate channel | Persistent real-time Watch Space chat |
| Room members cannot see who is currently present | Live Socket.IO presence updates |
| Room context is difficult to recall | Q&A and trivia grounded in the room's timeline events |
| Recommendations should reflect individual viewing | Per-user Interaction data and a deterministic hybrid scorer |

This is a demonstrator, not a streaming platform. It coordinates access to a
demo player and does not provide licensed video catalog delivery.

Personal recommendations also need to be based on individual viewing
behavior, rather than a Watch Space's shared playback position or private
room conversation. The current model stores per-user interactions and the
recommendation engine uses those interaction records; it does not use chat
text or shared playback state as a preference signal.

## Project objectives

1. Provide authenticated, membership-checked Watch Spaces.
2. Synchronize host-controlled playback and expose current room presence.
3. Persist room chat and timeline events.
4. Ground AI responses in the current Watch Space timeline and validate
   generated citations against stored events.
5. Track viewing duration per authenticated user when a room is linked to a
   published Title.
6. Provide deterministic recommendations from published catalog Titles and
   individual Interaction records, while returning an honest empty result
   when the available data cannot support a recommendation.

## Implemented features

### Synchronized Watch Spaces

- Authenticated users can create rooms and join with a six-character invite
  code.
- The creator is recorded as `hostUserId` and as a participant.
- Room listing is limited to the caller's own rooms and rooms they joined;
  invite codes are omitted from list responses.
- A room member joins its Socket.IO room before playback and chat actions.
- Only the room host can issue `play`, `pause`, or `seek` playback commands.
- The server persists a playback state, position, and time anchor and sends
  timestamped updates to room members.

### Real-time chat

- Members who joined the Socket.IO room can send messages of up to 500
  characters.
- Messages are stored in MongoDB and broadcast to the room.
- Members can request the most recent 50 messages; the server emits them in
  chronological order.

### Participant presence

- The backend tracks connected sockets per user and Watch Space in memory.
- Presence updates contain the current room participant list and a
  `joined`/`left` change when the participant's last socket enters or leaves.
- Multiple tabs or sockets for the same user do not cause an early `left`
  event.
- Presence is connection state, not persistent attendance history.

### JWT authentication and RBAC

- Registration and sign-in return a signed JWT.
- Protected REST routes read the bearer token; Socket.IO verifies the token
  from `handshake.auth.token`.
- The server attaches the authenticated ID to `req.user.id` or
  `socket.data.userId`.
- User roles are `viewer`, `host`, and `admin`; the default role is `viewer`.
- Room ownership and membership are checked separately from account roles.
  Admins can create timeline events and generate trivia for rooms; playback
  controls remain host-only.

### AI contextual Q&A using Gemini

- An authenticated room member asks a question with the current playback
  timestamp.
- The service retrieves up to 20 recent timeline events at or before that
  timestamp and sends that context to Gemini.
- Returned citations must refer to the supplied event IDs and exact
  timestamps. The service does not use chat messages or outside catalog
  metadata as context.
- Gemini calls have a timeout and provider errors are returned without
  exposing provider credentials.
- The integration is covered by automated tests with mocked provider
  responses. A live Gemini request using developer credentials was not part
  of verification.

### AI trivia generation

- A Watch Space owner or admin can request five multiple-choice questions.
- At least three timeline events are required.
- Each question has four distinct choices; source event IDs and timestamps
  are validated against the room timeline before questions are saved.
- Questions and explanations are checked to prevent internal schema field
  names from appearing in user-facing text.
- Room members can retrieve saved questions.

### Timeline event management

- A room host or admin can add an event with a timestamp, title,
  description, and category.
- Room members can list timeline events in timestamp order.
- Timeline events are scoped to a Watch Space.
- Event update and delete endpoints are not implemented.

### Individual viewing progress tracking

- Viewing progress is associated with the authenticated user and the
  Watch Space's `titleRef`, not a client-supplied user or Title ID.
- The frontend accumulates active local playback duration using a monotonic
  clock. Seeking, pausing, buffering, disconnecting, or switching rooms does
  not count shared position jumps as watched duration.
- The backend uses monotonic maximum updates for saved snapshots, so stale
  snapshots cannot reduce the saved total. Cumulative watched seconds can
  exceed a Title's duration when a user rewatches it.
- The relationship must resolve to a published Title before progress can be
  read or recorded.

### Hybrid recommendation engine

- `GET /api/recommendations` is authenticated and derives its user ID from
  the JWT.
- Only published Titles and the Interaction fields needed for scoring are
  queried.
- Already-interacted Titles are excluded; response metadata and explanations
  do not include other users' IDs or private interaction records.
- The dashboard contains a recommendation rail with loading, empty, and
  retryable error states.

## Technology stack

| Technology | Role | Why it is used |
|---|---|---|
| React 19 | Frontend UI | Builds the authenticated dashboard and reusable panels with stateful, composable components. |
| React DOM | Browser rendering | Mounts the React application into the browser document. |
| Vite 8 | Frontend tooling | Provides the development server and optimized production bundle. |
| JavaScript and CSS | Application and presentation | Keeps both application tiers in the JavaScript ecosystem; CSS implements responsive layouts and accessible states. |
| Node.js and Express 5 | Backend runtime and REST API | Hosts the API, authentication middleware, and application services. |
| Socket.IO 4 | Real-time communication | Delivers room-scoped playback updates, chat, and participant presence. |
| `socket.io-client` | Frontend real-time client | Opens the authenticated Socket.IO connection and exchanges room events with the backend. |
| MongoDB and Mongoose 9 | Persistence and ODM | Stores document-oriented room and user data with model-level validation and indexes. |
| `jsonwebtoken` | Authentication | Signs and verifies JWTs for protected REST requests and Socket.IO handshakes. |
| `bcryptjs` | Password security | Hashes account passwords before persistence and verifies credentials at sign-in. |
| `cors` and `dotenv` | Backend configuration | Enables cross-origin requests and loads local server configuration; the current CORS policy is permissive and should be tightened before deployment. |
| Google Gemini API | Generative AI | Produces timeline-grounded contextual answers and trivia; provider calls stay on the server. |
| Node.js native `fetch` | Provider HTTP client | Sends Gemini requests without another HTTP-client dependency and supports abort-based timeouts. |
| Node.js `node:test` | Automated testing | Runs backend and frontend tests with the repository's built-in test runner and without an additional test framework. |
| ESLint | Frontend linting | Checks JavaScript and React Hooks conventions before build. |
| `nodemon` | Backend development tool | Restarts the backend process after source changes during local development. |

The root `package.json` does not define scripts or workspaces. Install and run
the frontend and backend from their respective package directories.

### Why this technology combination?

- React and Vite support quick iteration on the interactive dashboard.
- Express exposes conventional HTTP APIs while Socket.IO handles events that
  need to reach connected room members without polling.
- MongoDB and Mongoose persist room-oriented documents and enforce schema
  constraints.
- JWT verification provides a shared authentication mechanism across REST
  and sockets; bcryptjs prevents storing account passwords as plaintext.
- Gemini adds generative features while timeline retrieval and citation
  validation remain under backend control.

## System architecture

```mermaid
flowchart LR
    Browser["React + Vite browser app"]
    Auth["JWT in browser local storage"]
    REST["Express REST API"]
    Socket["Socket.IO server"]
    Middleware["JWT, role, and room-membership checks"]
    Controllers["Controllers"]
    Services["Domain and recommendation services"]
    Mongo["MongoDB via Mongoose"]
    Gemini["Gemini Generative Language API"]

    Browser --> Auth
    Browser -->|"Bearer token"| REST
    Browser -->|"handshake.auth.token"| Socket
    REST --> Middleware
    Socket --> Middleware
    Middleware --> Controllers
    Controllers --> Services
    Services <--> Mongo
    Services -->|"timeline-grounded AI requests"| Gemini
    Socket <--> Mongo
```

REST and Socket.IO share the HTTP server created in
[`server/src/server.js`](server/src/server.js). Express routes are mounted at
`/api/auth`, `/api/watch-spaces`, and `/api/recommendations`. Socket event
handlers are registered for authenticated sockets before the server starts
listening.

### Recommendation data flow

```mermaid
flowchart TD
    Request["Authenticated GET /api/recommendations"]
    Published["Load published Titles"]
    Own["Load requester's Interactions for published Titles"]
    Similar["Find users with enough shared published-title interactions"]
    Histories["Load those users' published-title Interaction fields"]
    Scorer["Pure deterministic scoring service"]
    Filter["Exclude requester's interacted Titles"]
    Response["Safe Title metadata, score, and explanation"]

    Request --> Published --> Own --> Similar --> Histories --> Scorer
    Own --> Scorer
    Published --> Scorer
    Scorer --> Filter --> Response
```

The scorer and data service are separate: MongoDB access is in the data
service, while ranking is performed by
[`recommendationScoringService.js`](server/src/services/recommendationScoringService.js).

## Application workflow

```mermaid
sequenceDiagram
    actor Viewer
    participant UI as React dashboard
    participant API as Express API
    participant DB as MongoDB
    participant RT as Socket.IO

    Viewer->>UI: Register or sign in
    UI->>API: POST /api/auth/register or /login
    API->>DB: Store/read account
    API-->>UI: JWT and public user fields
    UI->>RT: Connect with handshake.auth.token
    RT-->>UI: Authenticated connection
    Viewer->>UI: Create a room or submit an invite code
    UI->>API: Protected Watch Space request
    API->>DB: Persist/check room and membership
    UI->>RT: watch-space:join {watchSpaceId}
    RT-->>UI: playback:state and presence:updated
    Viewer->>UI: Host plays/seeks or member chats
    UI->>RT: playback:control or chat:send
    RT-->>UI: playback:updated, chat:message, presence:updated
```

## Hybrid recommendation system

The implementation is deterministic and explainable, but it is a
content-based/collaborative blend over the data currently modeled. It is not
a trained machine-learning model.

### Content-based filtering

For each interaction, the scorer derives an affinity from available fields:

- Watch fraction: `min(watchedSeconds / durationSeconds, 1)`, weight `0.4`.
- Completion: `1` when completed, otherwise `0`, weight `0.3`.
- Normalized rating: `(rating - 1) / 4` for ratings from 1 to 5, weight `0.3`.

The affinity is the weighted mean of the available signals; weights are
renormalized when a signal is unavailable. The user's preference for a genre
is the average affinity of their interacted published Titles carrying that
genre. A candidate's content score is the average preference for its matching
genres.

### Collaborative filtering

Each user is represented by interaction-affinity values for published
Titles. Similarity uses cosine similarity, requires at least two shared
published Title interactions, and is reduced by the shrinkage factor
`sharedTitles / (sharedTitles + 2)`. A candidate's collaborative score is
the similarity-weighted mean of neighbors' interaction affinities for that
candidate.

`Interaction.coWatchUserIds` is stored by the model but is not currently a
scoring signal.

### Hybrid weighting and fallbacks

When both signals are available, the final score is:

```text
0.60 * contentScore + 0.40 * collaborativeScore
```

When only one signal is available, that signal is used at full weight. The
service returns an empty list when the user has no usable history, there are
no unseen published candidates, or no candidate has an available scoring
signal. Results are ordered by descending score with normalized Title ID as
the deterministic tie-breaker.

Only Titles with `isPublished: true` are candidates. Titles the requesting
user has already interacted with are excluded. Explanations mention matching
genres from the requesting user's history and, when applicable, use generic
wording about viewers with similar interactions; other users' IDs and records
are not returned.

### Evaluation limitations

Automated scoring tests use synthetic fixtures. The repository has no
documented held-out recommendation dataset, offline evaluation runner, or
measured Precision@5 result. No Precision@5 threshold is claimed. Results
depend on the actual published catalog and per-user Interaction records
available in the connected database.

## Database design

MongoDB is accessed through Mongoose. Schemas define the following models:

| Model | Main fields and purpose |
|---|---|
| `User` | `name`, unique normalized `email`, hidden password hash, optional `profilePicture`, and `role` (`viewer`, `host`, `admin`; default `viewer`). Timestamps are enabled. Passwords are hashed with `bcryptjs`. |
| `WatchSpace` | `roomName`, required legacy string `titleId`, optional ObjectId `titleRef` to `Title`, `hostUserId`, unique `inviteCode`, `status`, `participantIds`, room settings, and shared playback state. Timestamps are enabled. |
| `Title` | `name`, `isPublished` (default `false`), `genres`, positive `durationSeconds`, and optional embedded `videoAsset` (`provider`, opaque `assetKey`, optional video `contentType`). A multikey `genres` index is declared; names are not unique. |
| `Interaction` | User-specific `userId`, `titleId`, cumulative `watchedSeconds`, `completed`, optional `rating`, `coWatchUserIds`, and nullable `lastWatchedAt`. Timestamps and unique `{ userId, titleId }`, `{ titleId, rating }`, and `{ userId, lastWatchedAt }` indexes are declared. |
| `TimelineEvent` | `watchSpaceId`, `timestampSeconds`, `title`, `description`, `category`; indexed by Watch Space and timestamp. |
| `ChatMessage` | `watchSpaceId`, `senderId`, sender-name snapshot, and message; indexed by room and creation time. |
| `TriviaQuestion` | `watchSpaceId`, question, four unique choices, correct answer, explanation, source timeline event IDs, and timestamp. |

### Title relationships and compatibility

`WatchSpace.titleId` remains a required string used by existing room
creation and display flows. `WatchSpace.titleRef` is a separate optional
ObjectId reference to `Title`; the existing room-creation controller currently
does not accept or assign `titleRef`. As a result, legacy rooms remain valid,
but viewing-progress recording requires a valid published `Title` reference
that is associated with the room by a trusted setup process. No Title CRUD,
publishing, migration, or association API is present.

## Repository structure

```text
.
├── client/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   ├── eslint.config.js
│   ├── src/
│   │   ├── App.jsx
│   │   ├── App.css
│   │   ├── index.css
│   │   ├── socket.js
│   │   ├── assets/
│   │   ├── components/
│   │   │   ├── ContextualQaPanel.jsx
│   │   │   ├── RecommendationRail.js
│   │   │   └── TimelineEventPanel.jsx
│   │   ├── services/
│   │   │   ├── authApi.js
│   │   │   ├── contextualQaApi.js
│   │   │   ├── recommendationApi.js
│   │   │   ├── timelineEventApi.js
│   │   │   └── viewingProgressApi.js
│   │   └── utils/
│   │       └── viewingDurationTracker.js
│   └── test/
├── server/
│   ├── package.json
│   ├── src/
│   │   ├── server.js
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── services/
│   │   ├── sockets/
│   │   └── utils/
│   └── test/
├── package.json
├── package-lock.json
├── LICENSE
└── README.md
```

The frontend test directory contains Node.js tests for API clients, the
recommendation rail, and the viewing-duration tracker. Backend tests cover
controllers/routes, models, recommendation scoring and data access, and
Socket.IO handlers.

## Prerequisites

- Ubuntu 22.04/24.04 or another supported Linux distribution.
- Node.js `^20.19.0` or `>=22.12.0`; Node.js 22 LTS is recommended. These
  ranges match the installed Vite version's declared engine support.
- npm (installed with Node through nvm in the commands below).
- MongoDB reachable by the server; the local setup below uses Docker.
- A Gemini API key and model name only if using contextual Q&A or trivia.
- Git, `curl`, `openssl`, and Docker for the copy-paste local setup.

## Ubuntu installation and setup

The commands below use a local MongoDB container and a generated local JWT
secret. Do not use a production MongoDB URI for local development.

### 1. Install system tools and Node.js

```bash
sudo apt update
sudo apt install -y ca-certificates curl git openssl docker.io
sudo systemctl enable --now docker

curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 22
nvm use 22

node --version
npm --version
```

Confirm Node reports at least `v22.12.0`.

### 2. Start a local MongoDB container

```bash
sudo docker run -d \
  --name netflix-ai-watch-spaces-mongodb \
  --restart unless-stopped \
  -p 127.0.0.1:27017:27017 \
  -v netflix-ai-watch-spaces-data:/data/db \
  mongo:8.0
```

If you already operate a local MongoDB server, skip this command and use its
connection URI in the next step.

### 3. Clone the repository and install dependencies

```bash
cd ~
git clone https://github.com/pavanbotla920/netflix-ai-watch-spaces.git
cd ~/netflix-ai-watch-spaces

npm --prefix server install
npm --prefix client install
```

The root package is not an npm workspace; installing only at the root does
not install the frontend and backend packages.

### 4. Configure the backend

```bash
cd ~/netflix-ai-watch-spaces/server
cat > .env <<EOF
MONGODB_URI=mongodb://127.0.0.1:27017/netflix_ai_watch_spaces_local
JWT_SECRET=$(openssl rand -hex 32)
JWT_EXPIRES_IN=7d
PORT=5000
NODE_ENV=development
EOF
```

The generated JWT secret is written only to the ignored `server/.env` file.
Keep that file local. To enable Gemini-backed features, edit `server/.env`
and add your own `GEMINI_API_KEY` and `GEMINI_MODEL` values. If those two
variables are absent, the server can still start, but the AI endpoints return
a configuration error.

### 5. Start the backend and frontend

In the first terminal:

```bash
cd ~/netflix-ai-watch-spaces/server
npm start
```

In a second terminal:

```bash
cd ~/netflix-ai-watch-spaces/client
npm run dev
```

Open the Vite URL printed in the client terminal (normally
`http://localhost:5173`). The API and Socket.IO client currently use
`http://localhost:5000`; changing the backend port also requires updating the
frontend's hard-coded API/socket base URLs.

### 6. Run checks

From the repository root:

```bash
npm --prefix server test
npm --prefix client test
npm --prefix client run lint
npm --prefix client run build
```

The backend package does not define an ESLint or build script.

## Windows installation and setup

The steps below use PowerShell and Docker Desktop for local MongoDB. Install
[Git for Windows](https://git-scm.com/download/win), [Node.js
22.12.0 or newer](https://nodejs.org/en/download), and
[Docker Desktop](https://www.docker.com/products/docker-desktop/) first.
Start Docker Desktop before creating the MongoDB container.

### 1. Clone and install dependencies

```powershell
Set-Location $HOME
git clone https://github.com/pavanbotla920/netflix-ai-watch-spaces.git
Set-Location "$HOME\netflix-ai-watch-spaces"

npm --prefix server install
npm --prefix client install
```

### 2. Start local MongoDB

```powershell
docker run -d --name netflix-ai-watch-spaces-mongodb --restart unless-stopped -p 127.0.0.1:27017:27017 -v netflix-ai-watch-spaces-data:/data/db mongo:8.0
```

If a container with this name already exists, start it with
`docker start netflix-ai-watch-spaces-mongodb`. Alternatively, use a MongoDB
installation already running on your machine.

### 3. Create the backend environment file

```powershell
Set-Location "$HOME\netflix-ai-watch-spaces\server"
$jwtSecret = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
@"
MONGODB_URI=mongodb://127.0.0.1:27017/netflix_ai_watch_spaces_local
JWT_SECRET=$jwtSecret
JWT_EXPIRES_IN=7d
PORT=5000
NODE_ENV=development
"@ | Set-Content -Encoding ascii .env
Remove-Variable jwtSecret
```

The generated value is written to the ignored `server/.env` and is not
printed by the command. To enable Gemini-backed Q&A and trivia, add your own
`GEMINI_API_KEY` and `GEMINI_MODEL` values to that file. Do not commit it.

### 4. Start the backend and frontend

In one PowerShell terminal:

```powershell
Set-Location "$HOME\netflix-ai-watch-spaces\server"
npm start
```

In a second PowerShell terminal:

```powershell
Set-Location "$HOME\netflix-ai-watch-spaces\client"
npm run dev
```

Open the Vite URL shown in the client terminal, normally
`http://localhost:5173`. The frontend currently targets the backend at
`http://localhost:5000`.

### 5. Run checks

From the repository root:

```powershell
npm --prefix server test
npm --prefix client test
npm --prefix client run lint
npm --prefix client run build
```

## Environment variables

This table reflects environment variables read in `server/src`. No frontend
environment-variable configuration is present; its API and Socket.IO base
URLs are currently hard-coded to localhost.

| Variable | Required? | Default / purpose |
|---|---|---|
| `MONGODB_URI` | Yes to start successfully | Passed to `mongoose.connect`. For the local Docker setup, use the local URI shown above. |
| `JWT_SECRET` | Yes for authentication | Used to sign and verify REST and Socket.IO JWTs. Generate a strong private value. |
| `JWT_EXPIRES_IN` | No | JWT lifetime; defaults to `7d`. |
| `PORT` | No | HTTP/Socket.IO port; defaults to `5000`. |
| `NODE_ENV` | No | When `development`, enables limited database-name and login-result diagnostics. |
| `GEMINI_API_KEY` | Required for AI endpoints | Server-side Gemini credential. Never put it in frontend configuration. |
| `GEMINI_MODEL` | Required for AI endpoints | Gemini model identifier; there is no code default. |

`server/src/server.js` loads dotenv when the server starts. Do not commit
`server/.env`; `.gitignore` excludes `.env` files.

## REST API

The API base URL in the current frontend is `http://localhost:5000`. Unless
otherwise noted, endpoints require:

```http
Authorization: Bearer <JWT>
```

Error responses generally use `{ "success": false, "message": "..." }`.

### Health and authentication

| Method and path | Access | Request and behavior |
|---|---|---|
| `GET /api/health` | Public | Health response indicating the API process is running. |
| `POST /api/auth/register` | Public | JSON: `{ "name": "...", "email": "...", "password": "..." }`. Password must be at least 8 characters. Returns a JWT and public user fields. |
| `POST /api/auth/login` | Public | JSON: `{ "email": "...", "password": "..." }`. Returns a JWT and public user fields on success. |
| `GET /api/auth/me` | Authenticated | Returns the current user's public profile fields. |
| `GET /api/auth/admin-test` | Admin | Example role-protected route; checks the current database role. |

### Watch Spaces and room features

| Method and path | Access | Request and behavior |
|---|---|---|
| `POST /api/watch-spaces` | Authenticated | Creates a room. `roomName` and legacy string `titleId` are required. Optional settings: `maxParticipants` (2–50), `aiVerbosity` (`minimal`, `normal`, `chatty`), and `votingEnabled` (boolean). The response includes the invite code. |
| `GET /api/watch-spaces` | Authenticated | Lists scheduled/live rooms where the caller is host or participant. Invite codes are excluded. |
| `POST /api/watch-spaces/join` | Authenticated | JSON: `{ "inviteCode": "..." }`. Joins a non-ended room if it has capacity. |
| `POST /api/watch-spaces/:watchSpaceId/timeline-events` | Room host or admin | JSON: `{ "timestampSeconds": 120, "title": "...", "description": "...", "category": "..." }`. |
| `GET /api/watch-spaces/:watchSpaceId/timeline-events` | Room member | Returns the room's events ordered by video timestamp. |
| `POST /api/watch-spaces/:watchSpaceId/trivia/generate` | Room owner or admin | Generates and saves five questions; at least three timeline events are required. No request body is required. |
| `GET /api/watch-spaces/:watchSpaceId/trivia` | Room member | Returns saved trivia questions. |
| `POST /api/watch-spaces/:watchSpaceId/qa` | Room member | JSON: `{ "question": "...", "timestampSeconds": 120 }`. Question length is limited to 500 characters. Uses up to 20 timeline events at or before the timestamp. |
| `GET /api/watch-spaces/:watchSpaceId/viewing-progress` | Room member | Returns that authenticated user's progress for the room's published Title reference. |
| `POST /api/watch-spaces/:watchSpaceId/viewing-progress` | Room member | JSON: `{ "watchedSeconds": 125.5, "completed": true, "rating": 4 }`. `watchedSeconds` is required and non-negative; `completed` and integer `rating` (1–5) are optional. User and Title IDs are derived server-side. |

Watch Space-specific routes return `400` for invalid room IDs, `404` when a
room is not found, and `403` for non-members where membership is required.
Viewing-progress routes require an associated published Title and return
`422` if it is missing, invalid, or unpublished.

### Recommendations

| Method and path | Access | Request and response |
|---|---|---|
| `GET /api/recommendations?limit=10` | Authenticated | `limit` is optional, defaults to 10, and accepts only integers from 1 to 20. Returns `{ "success": true, "recommendations": [...] }`. |

Each recommendation contains only:

```json
{
  "titleId": "<Title ObjectId>",
  "name": "<published Title name>",
  "genres": ["<genre>"],
  "score": 0.82,
  "explanation": "<privacy-safe explanation>"
}
```

The user identity is taken from the verified JWT, not a query parameter.
An empty array is a valid result when no usable history or unseen candidate
exists. No Title creation, catalog import, or publishing endpoint is currently
implemented.

## Socket.IO events

The browser connects to `http://localhost:5000` using WebSocket transport and
sends `{ "token": "<JWT>" }` in the Socket.IO handshake auth object. A
missing, invalid, or expired token rejects the connection. Room events are
authorized against current Watch Space membership.

| Event | Direction | Payload / behavior |
|---|---|---|
| `watch-space:join` | Client → server | `{ "watchSpaceId": "..." }`. Joins a member to the room; an optional callback receives `{ success, message }`. Server then emits the current `playback:state` and presence snapshot. |
| `playback:state` | Server → joining client | `{ watchSpaceId, playback: { state, positionSeconds }, serverTime }`. |
| `playback:control` | Client → server | `{ watchSpaceId, action, positionSeconds? }`; `action` is `play`, `pause`, or `seek`. Only a member who is the host may control playback; an optional callback receives `{ success, message }`. |
| `playback:updated` | Server → room | `{ watchSpaceId, playback, action, updatedBy, serverTime }`. |
| `chat:send` | Client → server | `{ watchSpaceId, message }`. Message must be non-empty and at most 500 characters; optional callback receives `{ success, message }`. |
| `chat:message` | Server → room | `{ watchSpaceId, chatMessage: { id, watchSpaceId, senderId, senderName, message, createdAt } }`. |
| `chat:history` | Client → server and server → requesting socket | Request `{ watchSpaceId }`; server emits `{ watchSpaceId, messages }` and returns an acknowledgement. Up to 50 messages are returned chronologically. |
| `presence:updated` | Server → room | `{ watchSpaceId, participants, change }`. Participant entries contain `userId`, `name`, and `role`; `change` is `null` or `{ type: "joined" \| "left", participant }`. |
| `disconnect` | Client/server lifecycle | Removes the socket from in-memory presence. A user remains present while another of their sockets remains in the room. |

Callback acknowledgements are used for join, playback control, and chat
actions. Socket event names and payloads are defined in
`server/src/sockets/` and consumed by `client/src/App.jsx`.

## Testing

The backend and frontend use Node's built-in test runner; no Jest or
Supertest setup is present.

```bash
# Backend tests
npm --prefix server test

# Frontend tests
npm --prefix client test

# Frontend lint and production bundle
npm --prefix client run lint
npm --prefix client run build
```

Tests use synthetic records and mocked Mongoose operations, Socket.IO
handlers, or provider responses where appropriate. Running these test suites
does not require a live MongoDB instance or Gemini API key.

## Verified test results

The following checks were run against the current repository:

| Check | Result |
|---|---:|
| Backend `npm --prefix server test` | **104 passed** |
| Frontend `npm --prefix client test` | **22 passed** |
| Frontend `npm --prefix client run lint` | **Passed** |
| Frontend `npm --prefix client run build` | **Passed** |

These are local automated test/build results, not evidence of production
deployment or production readiness.

## Screenshots

> **Screenshot placeholders:** No application screenshots are currently
> included in the repository. Replace these entries with genuine captures
> from a locally running application before publishing screenshots.

Save approved captures under `docs/screenshots/` (create that directory when
adding the files), use synthetic/demo data, and avoid showing tokens, email
addresses, private room details, or other personal information.

| View | Placeholder |
|---|---|
| Dashboard and Watch Spaces | Add `docs/screenshots/dashboard.png` |
| Synchronized playback and presence | Add `docs/screenshots/watch-space.png` |
| Chat and timeline-grounded Q&A | Add `docs/screenshots/contextual-qa.png` |
| Recommendations | Add `docs/screenshots/recommendations.png` |

After adding each image, replace its placeholder with a relative Markdown
image link, for example:

```markdown
![Dashboard with demo Watch Spaces](docs/screenshots/dashboard.png)
```

## Manual demonstration workflow

1. Start local MongoDB, configure `server/.env`, and start the backend and
   frontend using the setup commands above.
2. Register a user in the browser. The dashboard signs in through the API
   and establishes an authenticated Socket.IO connection.
3. Create a Watch Space with a room name and a legacy `titleId`. Share the
   returned invite code with a second test account and join the room.
4. Open the room's player. The host can issue playback controls; other room
   members receive synchronized playback and presence updates. Members can
   send chat messages.
5. As the room host, add timeline events. Ask contextual questions about
   events at or before the current playback position. Add at least three
   events before requesting trivia generation.
6. To exercise viewing progress, the room must have a valid `titleRef` to a
   published `Title`; a legacy `titleId` string alone is not sufficient.
7. To see recommendations, the database must contain published Titles and
   enough individual Interaction history to produce a content or
   collaborative signal. Without that data, the UI intentionally displays
   the empty state.

There is no catalog import or room-to-Title association UI/API in the current
repository, so steps 6 and 7 require prepared database data from a trusted
local development process.

## Security considerations

- Keep `JWT_SECRET`, Gemini credentials, and MongoDB connection strings in
  the ignored server-side `.env`; never place them in frontend code or commit
  them.
- JWTs are stored in browser local storage. This is convenient for the
  prototype but increases impact if the browser is exposed to cross-site
  scripting; production deployments should use HTTPS and evaluate a safer
  token storage/session design.
- The API verifies bearer tokens and Socket.IO handshake tokens. Sensitive
  room operations also check owner/member status; playback control is
  host-only.
- Viewing progress uses the authenticated ID and the room's server-held
  `titleRef`; it does not accept user or Title identity from the client.
- Gemini is called server-side. Timeline context is sent to Google's Gemini
  API for Q&A/trivia; do not submit content unless its use with that provider
  is authorized.
- Express and Socket.IO currently use permissive CORS configuration. Restrict
  allowed origins before exposing a deployment beyond local development.
- The sample player uses an external MDN demo video URL. It is not a Netflix
  stream or a production media delivery system.
- Do not use real production data when following the local test workflow.

## Limitations and descoped requirements

- **No production deployment evidence:** the repository has no verified
  deployment configuration, monitoring, or production runbook.
- **No title catalog workflow:** models exist, but there are no Title CRUD,
  import, publish, or Watch Space `titleRef` association endpoints. New
  Watch Spaces currently use the legacy string `titleId` field.
- **Recommendation evaluation is synthetic:** there is no held-out dataset
  or measured Precision@5. `coWatchUserIds` is stored but not used by the
  current scoring service.
- **No external catalog metadata:** names and genres must already exist in
  published Title documents. The application does not invent or fetch
  metadata.
- **Playback is a synchronized demo player, not streaming infrastructure:**
  no DRM, licensed catalog integration, adaptive streaming, or server-side
  media hosting is implemented.
- **Viewing history UI is limited:** individual Interaction progress is
  stored for scoring, but there is no separate watch-history screen, rating
  workflow, or analytics dashboard.
- **Voting is not implemented:** `votingEnabled` is a stored Watch Space
  setting; no voting API or Socket.IO voting workflow is present.
- **No subtitle variations, session analytics, or admin content-management
  dashboard** are present.
- **Contextual Q&A is timeline retrieval, not a vector RAG system:** it
  retrieves timestamp-bounded events from MongoDB; there are no embeddings
  or vector database.
- **Timeline event management is create/list only:** update and delete
  operations are absent.
- **Presence is in-memory:** it is not shared across multiple backend
  instances and is not persisted.
- **Frontend base URLs are hard-coded** to `http://localhost:5000`; no
  environment-based frontend deployment configuration is implemented.

## Future enhancements

- Add authorized Title catalog import, publication, and Watch Space
  association workflows.
- Add an individual ratings/history interface and richer user-controlled
  preference signals.
- Use `coWatchUserIds` only after defining privacy, consent, and
  authorization rules for co-viewing data.
- Create a controlled held-out recommendation dataset and report offline
  metrics such as Precision@5, with a documented baseline.
- Add explicit APIs/UI for voting, subtitle choices, analytics, and
  administration if they remain product requirements.
- Add production CORS allowlists, HTTPS, hardened session/token storage,
  rate limits, and deployment/observability configuration.
- Externalize frontend API and Socket.IO base URLs through build-time
  configuration.
- Consider a dedicated media provider integration with authorization and
  content-rights checks.

## Contributors and acknowledgements

The repository license credits `pavanbotla920` (see [`LICENSE`](LICENSE)).
No additional contributor list is maintained in the project documentation.

Thanks to the maintainers of React, Vite, Node.js, Express, Socket.IO,
MongoDB/Mongoose, and the other open-source packages used by the project, and
to Google for the Gemini API. This is an independent educational project and
is not affiliated with Netflix.
