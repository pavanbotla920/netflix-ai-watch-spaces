# Netflix AI Watch Spaces — Client

The client is a React application built with Vite. It signs in through the existing backend API and opens a JWT-authenticated Socket.IO connection after login succeeds.

## Run locally

Start the backend on `http://localhost:5000`, then run these commands from `client/`:

```sh
npm install
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173/`). Use an account registered with the backend.

## Login and Socket.IO

The login form sends the email and password as JSON to `POST http://localhost:5000/api/auth/login`. When the response includes a successful result and a token, the client stores the token under the `token` key in browser local storage. It then sends that token in the Socket.IO handshake auth object and connects.

The page shows login failures and Socket.IO connection status. Signing out disconnects the socket and removes the stored token. Passwords and tokens are not written to the browser console.

## Watch Spaces

After sign-in, the dashboard loads `GET http://localhost:5000/api/watch-spaces` with the stored JWT in an `Authorization: Bearer <token>` header. It provides forms to:

- create a room with `POST http://localhost:5000/api/watch-spaces`;
- join a room with `POST http://localhost:5000/api/watch-spaces/join`; and
- refresh the available spaces list.

Create and join responses are shown in the dashboard, including the newly created invite code or joined room details. Loading, empty, error, and success states are displayed without exposing the JWT or request credentials.

## Checks

Run these commands from `client/`:

```sh
npm run build
npm run lint
```
