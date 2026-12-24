import { useCallback, useEffect, useState } from "react";
import socket, { connectSocket } from "./socket";
import "./App.css";

function App() {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isAuthenticated, setIsAuthenticated] = useState(() => Boolean(localStorage.getItem("token")));
    const [loginError, setLoginError] = useState("");
    const [connectionStatus, setConnectionStatus] = useState(() =>
        localStorage.getItem("token") ? "Connecting" : "Not connected"
    );
    const [connectionError, setConnectionError] = useState("");
    const [watchSpaces, setWatchSpaces] = useState([]);
    const [listLoading, setListLoading] = useState(false);
    const [listError, setListError] = useState("");
    const [createForm, setCreateForm] = useState({
        roomName: "",
        titleId: "",
        maxParticipants: "8",
        aiVerbosity: "normal",
        votingEnabled: true,
    });
    const [createPending, setCreatePending] = useState(false);
    const [createFeedback, setCreateFeedback] = useState(null);
    const [joinCode, setJoinCode] = useState("");
    const [joinPending, setJoinPending] = useState(false);
    const [joinFeedback, setJoinFeedback] = useState(null);

    useEffect(() => {
        const handleConnect = () => {
            setConnectionStatus("Connected");
            setConnectionError("");
        };
        const handleDisconnect = () => setConnectionStatus("Disconnected");
        const handleConnectError = (error) => {
            setConnectionStatus("Connection failed");
            setConnectionError(error.message || "The watch-space server could not be reached.");
        };

        socket.on("connect", handleConnect);
        socket.on("disconnect", handleDisconnect);
        socket.on("connect_error", handleConnectError);

        return () => {
            socket.off("connect", handleConnect);
            socket.off("disconnect", handleDisconnect);
            socket.off("connect_error", handleConnectError);
        };
    }, []);

    const fetchWatchSpaces = useCallback(async () => {
        const token = localStorage.getItem("token");
        if (!token) return;

        setListLoading(true);
        setListError("");
        try {
            const response = await fetch("http://localhost:5000/api/watch-spaces", {
                headers: { Authorization: `Bearer ${token}` },
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.success) {
                throw new Error(data.message || "We couldn't load your watch spaces.");
            }
            if (!Array.isArray(data.watchSpaces)) {
                throw new Error("The server returned an invalid watch spaces response.");
            }
            setWatchSpaces(data.watchSpaces);
        } catch (error) {
            setListError(error.message || "We couldn't load your watch spaces.");
        } finally {
            setListLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!isAuthenticated) return;
        const loadTimer = window.setTimeout(() => {
            fetchWatchSpaces();
        }, 0);
        return () => window.clearTimeout(loadTimer);
    }, [isAuthenticated, fetchWatchSpaces]);

    useEffect(() => {
        if (isAuthenticated && localStorage.getItem("token") && !socket.connected) {
            connectSocket();
        }
    }, [isAuthenticated]);

    async function handleSubmit(event) {
        event.preventDefault();
        if (isSubmitting) return;

        setIsSubmitting(true);
        setLoginError("");

        try {
            const response = await fetch("http://localhost:5000/api/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, password }),
            });
            const data = await response.json().catch(() => ({}));

            if (!response.ok || !data.success) {
                throw new Error(data.message || "We couldn't sign you in. Please try again.");
            }
            if (typeof data.token !== "string" || !data.token) {
                throw new Error("Sign-in succeeded, but no access token was returned.");
            }

            localStorage.setItem("token", data.token);
            setIsAuthenticated(true);
            setConnectionStatus("Connecting");
            setConnectionError("");
        } catch (error) {
            setLoginError(error.message || "Unable to sign in right now. Please try again.");
        } finally {
            setIsSubmitting(false);
        }
    }

    function handleLogout() {
        socket.disconnect();
        localStorage.removeItem("token");
        setIsAuthenticated(false);
        setEmail("");
        setPassword("");
        setLoginError("");
        setConnectionError("");
        setConnectionStatus("Not connected");
        setWatchSpaces([]);
        setListError("");
        setCreateFeedback(null);
        setJoinFeedback(null);
    }

    function updateCreateField(event) {
        const { name, value, type, checked } = event.target;
        setCreateForm((current) => ({
            ...current,
            [name]: type === "checkbox" ? checked : value,
        }));
    }

    async function submitCreate(event) {
        event.preventDefault();
        if (createPending) return;

        setCreatePending(true);
        setCreateFeedback(null);
        try {
            const token = localStorage.getItem("token");
            const response = await fetch("http://localhost:5000/api/watch-spaces", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                    roomName: createForm.roomName,
                    titleId: createForm.titleId,
                    maxParticipants: Number(createForm.maxParticipants),
                    aiVerbosity: createForm.aiVerbosity,
                    votingEnabled: createForm.votingEnabled,
                }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.success) {
                throw new Error(data.message || "We couldn't create your watch space.");
            }
            if (!data.watchSpace || typeof data.watchSpace.inviteCode !== "string") {
                throw new Error("The server returned an invalid create-space response.");
            }

            setCreateFeedback({
                type: "success",
                message: data.message,
                inviteCode: data.watchSpace.inviteCode,
            });
            setCreateForm((current) => ({ ...current, roomName: "", titleId: "" }));
            await fetchWatchSpaces();
        } catch (error) {
            setCreateFeedback({
                type: "error",
                message: error.message || "We couldn't create your watch space.",
            });
        } finally {
            setCreatePending(false);
        }
    }

    async function submitJoin(event) {
        event.preventDefault();
        if (joinPending) return;

        setJoinPending(true);
        setJoinFeedback(null);
        try {
            const token = localStorage.getItem("token");
            const response = await fetch("http://localhost:5000/api/watch-spaces/join", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ inviteCode: joinCode }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.success) {
                throw new Error(data.message || "We couldn't join that watch space.");
            }
            if (!data.watchSpace || typeof data.watchSpace.roomName !== "string") {
                throw new Error("The server returned an invalid join-space response.");
            }

            setJoinFeedback({
                type: "success",
                message: data.message,
                watchSpace: data.watchSpace,
            });
            setJoinCode("");
            await fetchWatchSpaces();
        } catch (error) {
            setJoinFeedback({
                type: "error",
                message: error.message || "We couldn't join that watch space.",
            });
        } finally {
            setJoinPending(false);
        }
    }

    function formatStatus(status) {
        if (!status) return "Available";
        return status.charAt(0).toUpperCase() + status.slice(1);
    }

    function getHostName(space) {
        if (typeof space.hostUserId === "object" && space.hostUserId?.name) {
            return space.hostUserId.name;
        }
        return "Watch Space host";
    }

    return (
        <div className="app-shell">
            <header className="site-header">
                <a className="brand" href="/" aria-label="Netflix AI Watch Spaces home">
                    <span className="brand-mark" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                    </span>
                    <span className="brand-name">watch<span>spaces</span></span>
                </a>
                <p className="header-note">A better kind of movie night</p>
            </header>

            {isAuthenticated ? (
                <main className="dashboard">
                    <section className="dashboard-heading" aria-labelledby="dashboard-heading">
                        <div>
                            <p className="eyebrow"><span className="eyebrow-dot" /> YOUR PEOPLE. YOUR SCREEN.</p>
                            <h1 id="dashboard-heading">Watch <span>Spaces</span></h1>
                        </div>
                        <div className="dashboard-actions">
                            <div className={`socket-status ${connectionStatus === "Connected" ? "is-connected" : ""}`} aria-live="polite">
                                <span className="status-indicator" aria-hidden="true" />
                                <div>
                                    <span>SOCKET</span>
                                    <strong>{connectionStatus}</strong>
                                </div>
                            </div>
                            <button className="logout-button" type="button" onClick={handleLogout}>Sign out</button>
                        </div>
                    </section>
                    {connectionError && (
                        <p className="dashboard-alert" role="alert">{connectionError}</p>
                    )}

                    <section className="action-grid" aria-label="Watch space actions">
                        <article className="action-card create-card">
                            <div className="card-heading">
                                <span className="card-number">01</span>
                                <div>
                                    <p>START A ROOM</p>
                                    <h2>Create a space</h2>
                                </div>
                            </div>
                            <form className="create-form" onSubmit={submitCreate}>
                                <div className="field">
                                    <label htmlFor="roomName">Room name</label>
                                    <input id="roomName" name="roomName" value={createForm.roomName} onChange={updateCreateField} placeholder="Friday night crew" required />
                                </div>
                                <div className="field">
                                    <label htmlFor="titleId">Title ID</label>
                                    <input id="titleId" name="titleId" value={createForm.titleId} onChange={updateCreateField} placeholder="e.g. tt1234567" required />
                                </div>
                                <div className="form-row">
                                    <div className="field">
                                        <label htmlFor="maxParticipants">Max participants</label>
                                        <input id="maxParticipants" name="maxParticipants" type="number" min="2" max="50" value={createForm.maxParticipants} onChange={updateCreateField} required />
                                    </div>
                                    <div className="field">
                                        <label htmlFor="aiVerbosity">AI verbosity</label>
                                        <select id="aiVerbosity" name="aiVerbosity" value={createForm.aiVerbosity} onChange={updateCreateField}>
                                            <option value="minimal">Minimal</option>
                                            <option value="normal">Normal</option>
                                            <option value="chatty">Chatty</option>
                                        </select>
                                    </div>
                                </div>
                                <label className="check-field" htmlFor="votingEnabled">
                                    <input id="votingEnabled" name="votingEnabled" type="checkbox" checked={createForm.votingEnabled} onChange={updateCreateField} />
                                    <span>Enable group voting</span>
                                </label>
                                {createFeedback && (
                                    <div className={`message message-${createFeedback.type}`} role={createFeedback.type === "error" ? "alert" : "status"} aria-live="polite">
                                        <p>{createFeedback.message}</p>
                                        {createFeedback.inviteCode && (
                                            <div className="invite-result">
                                                <span>INVITE CODE</span>
                                                <strong>{createFeedback.inviteCode}</strong>
                                            </div>
                                        )}
                                    </div>
                                )}
                                <button className="primary-button" type="submit" disabled={createPending}>
                                    {createPending ? <><span className="button-spinner" aria-hidden="true" /> Creating…</> : <>Create space <span aria-hidden="true">↗</span></>}
                                </button>
                            </form>
                        </article>

                        <article className="action-card join-card">
                            <div className="card-heading">
                                <span className="card-number">02</span>
                                <div>
                                    <p>BRING YOUR PEOPLE</p>
                                    <h2>Join a space</h2>
                                </div>
                            </div>
                            <form className="join-form" onSubmit={submitJoin}>
                                <div className="field">
                                    <label htmlFor="inviteCode">Invite code</label>
                                    <input id="inviteCode" name="inviteCode" value={joinCode} onChange={(event) => setJoinCode(event.target.value)} placeholder="Enter the room code" required />
                                </div>
                                {joinFeedback && (
                                    <div className={`message message-${joinFeedback.type}`} role={joinFeedback.type === "error" ? "alert" : "status"} aria-live="polite">
                                        <p>{joinFeedback.message}</p>
                                        {joinFeedback.watchSpace && (
                                            <div className="joined-result">
                                                <strong>{joinFeedback.watchSpace.roomName}</strong>
                                                <span>{formatStatus(joinFeedback.watchSpace.status)} · {joinFeedback.watchSpace.participantCount ?? 0} watching</span>
                                            </div>
                                        )}
                                    </div>
                                )}
                                <button className="secondary-button" type="submit" disabled={joinPending}>
                                    {joinPending ? <><span className="button-spinner" aria-hidden="true" /> Joining…</> : <>Join space <span aria-hidden="true">→</span></>}
                                </button>
                            </form>
                        </article>
                    </section>

                    <section className="spaces-section" aria-labelledby="spaces-heading">
                        <div className="spaces-heading">
                            <div>
                                <p className="section-kicker">ON THE SCREEN</p>
                                <h2 id="spaces-heading">Available spaces</h2>
                            </div>
                            <button className="refresh-button" type="button" onClick={fetchWatchSpaces} disabled={listLoading}>
                                {listLoading ? "Refreshing…" : "Refresh"}
                            </button>
                        </div>
                        {listLoading && watchSpaces.length === 0 && (
                            <div className="list-state" role="status" aria-live="polite">
                                <span className="button-spinner" aria-hidden="true" /> Loading watch spaces…
                            </div>
                        )}
                        {listError && (
                            <div className="list-state list-error" role="alert">
                                <p>{listError}</p>
                                <button type="button" onClick={fetchWatchSpaces}>Try again</button>
                            </div>
                        )}
                        {!listLoading && !listError && watchSpaces.length === 0 && (
                            <div className="list-state empty-state">
                                <span className="empty-mark" aria-hidden="true">W/S</span>
                                <div>
                                    <strong>No watch spaces yet</strong>
                                    <p>Create the first room or join with an invite code.</p>
                                </div>
                            </div>
                        )}
                        {watchSpaces.length > 0 && (
                            <div className="spaces-grid">
                                {watchSpaces.map((space) => (
                                    <article className="space-card" key={space._id || space.id}>
                                        <div className="space-card-top">
                                            <span className={`space-status status-${String(space.status || "available").toLowerCase()}`}>
                                                <i aria-hidden="true" /> {formatStatus(space.status)}
                                            </span>
                                            {typeof space.participantCount === "number" && (
                                                <span className="participant-count">{space.participantCount} watching</span>
                                            )}
                                        </div>
                                        <h3>{space.roomName}</h3>
                                        <p className="space-title">Title <span>{space.titleId}</span></p>
                                        <div className="space-meta">
                                            <span>Hosted by <strong>{getHostName(space)}</strong></span>
                                            {space.settings?.maxParticipants && (
                                                <span>Up to <strong>{space.settings.maxParticipants}</strong></span>
                                            )}
                                        </div>
                                    </article>
                                ))}
                            </div>
                        )}
                    </section>
                </main>
            ) : (
                <main className="welcome-layout">
                    <section className="intro" aria-labelledby="welcome-heading">
                        <p className="eyebrow"><span className="eyebrow-dot" /> YOUR PEOPLE. YOUR SCREEN.</p>
                        <h1 id="welcome-heading">Good films.<br />Better <span>together.</span></h1>
                        <p className="intro-copy">Pick up where the group chat left off. Sign in and make tonight a shared story.</p>
                        <div className="film-note" aria-hidden="true">
                            <span className="film-note-line" />
                            <span>ONE PLAY BUTTON. EVERYONE, IN SYNC.</span>
                        </div>
                    </section>
                    <section className="access-panel" aria-label="Sign in">
                        <>
                            <div className="panel-heading">
                                <span className="panel-kicker">WELCOME BACK</span>
                                <h2>Sign in to your space</h2>
                                <p>Your next movie night is just around the corner.</p>
                            </div>
                            <form className="login-form" onSubmit={handleSubmit}>
                                <div className="field">
                                    <label htmlFor="email">Email address</label>
                                    <input
                                        autoComplete="email"
                                        id="email"
                                        name="email"
                                        type="email"
                                        value={email}
                                        onChange={(event) => setEmail(event.target.value)}
                                        placeholder="you@example.com"
                                        required
                                    />
                                </div>
                                <div className="field">
                                    <label htmlFor="password">Password</label>
                                    <input
                                        autoComplete="current-password"
                                        id="password"
                                        name="password"
                                        type="password"
                                        value={password}
                                        onChange={(event) => setPassword(event.target.value)}
                                        placeholder="Enter your password"
                                        required
                                    />
                                </div>
                                {loginError && (
                                    <p className="message message-error" role="alert">{loginError}</p>
                                )}
                                <button className="primary-button" type="submit" disabled={isSubmitting}>
                                    {isSubmitting ? (
                                        <><span className="button-spinner" aria-hidden="true" /> Signing you in…</>
                                    ) : (
                                        <>Enter your space <span aria-hidden="true">↗</span></>
                                    )}
                                </button>
                            </form>
                            <p className="privacy-note">
                                <span aria-hidden="true">◆</span> Your seat is saved for you.
                            </p>
                        </>
                    </section>
                </main>
            )}

            <footer className="site-footer">
                <span>THE BEST PART IS WATCHING TOGETHER.</span>
                <span className="footer-mark" aria-hidden="true">W / S</span>
            </footer>
        </div>
    );
}

export default App;
