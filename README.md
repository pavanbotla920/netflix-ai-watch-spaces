# Netflix AI Watch Spaces

An AI-powered social viewing platform that enables users to watch media together through synchronized playback, real-time communication, contextual AI assistance, and personalized recommendations.

**Project Status:** Planning and initial setup

## Overview

Netflix AI Watch Spaces is an independent full-stack engineering project focused on building an interactive group-viewing experience.

Users will be able to create watch rooms, invite participants, synchronize playback, communicate through live chat, and interact with an AI assistant that provides contextual information about the currently playing content.

This is an educational project and is not affiliated with Netflix.

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React.js |
| Backend | Node.js, Express.js |
| Database | MongoDB |
| ODM | Mongoose |
| Real-time communication | Socket.IO |
| Authentication | JWT |
| Language | JavaScript |
| Testing | Jest, Supertest |

## Core Modules

### 1. Real-Time Watch Spaces
- User registration and login
- Create and join watch rooms
- Synchronized video playback
- Real-time chat
- Participant presence
- Host controls and reconnection handling

### 2. AI Content Engine
- Timeline-based trivia
- Contextual question answering
- Retrieval-Augmented Generation (RAG)
- Subtitle variations and group voting

#### Timeline-based trivia API

The backend generates trivia from the timeline events saved for a Watch Space.
Only the Watch Space owner or an admin can request generation; any authenticated
member can retrieve the saved questions.

- `POST /api/watch-spaces/:watchSpaceId/trivia/generate` — Generate and save
  five multiple-choice questions. At least three timeline events are required.
- `GET /api/watch-spaces/:watchSpaceId/trivia` — Retrieve saved trivia for a
  Watch Space. The caller must be a member of that Watch Space.

Both endpoints require `Authorization: Bearer <JWT>`.

Configure Gemini on the backend in `server/.env`:

```env
GEMINI_API_KEY=your-google-gemini-api-key
GEMINI_MODEL=your-gemini-model-id
```

Keep the API key server-side; never add it to frontend configuration or commit
the real value. The integration uses Node.js native `fetch` (Node.js 18 or
newer), sends the key in the `x-goog-api-key` header, and times out provider
requests safely. Generation returns HTTP 422 when the Watch Space has fewer
than three timeline events. The generated questions are validated against the
provided timeline event IDs and timestamps before they are stored.

#### Contextual Q&A API

Authenticated Watch Space members can ask questions grounded in that room's
timeline. Answers use at most the 20 most recent events at or before the
submitted playback position; requests with no such events return HTTP 422.
The backend validates every returned citation against the exact supplied event
IDs and timestamps.

- `POST /api/watch-spaces/:watchSpaceId/qa` — Ask a question about the story
  so far. The request body is `{ "question": "...", "timestampSeconds": 120 }`.
  Questions may contain up to 500 characters. The response includes `answer`
  and `citations` with each event ID, timestamp, and title.

This endpoint requires `Authorization: Bearer <JWT>` and Watch Space membership.
It reuses the backend-only `GEMINI_API_KEY` and `GEMINI_MODEL` configuration
documented above; no additional package or environment variable is needed.

### 3. Dashboard and Recommendations
- Watch history
- Personalized recommendations
- Session analytics
- Admin content management

## Architecture

The application will contain five logical layers:

1. React frontend
2. Express REST API
3. Socket.IO real-time communication
4. AI content and retrieval services
5. MongoDB persistence layer

## Development Approach

The project will be developed incrementally, with a focus on clean architecture, security, testing, documentation, and deployment.

Each completed feature will be accompanied by meaningful Git commits and appropriate verification.

## Current Progress

- [x] GitHub repository created
- [x] Local repository cloned
- [ ] Requirements and architecture documentation
- [ ] Frontend implementation
- [ ] Backend implementation
- [ ] Authentication
- [ ] Watch room functionality
- [ ] Real-time synchronization
- [ ] AI integration
- [ ] Testing
- [ ] Deployment

## Disclaimer

The application will use authorized demo media or user-provided media. It will not scrape Netflix or provide unauthorized access to copyrighted content.
