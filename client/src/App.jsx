import { useCallback, useEffect, useRef, useState } from "react";
import socket, { connectSocket } from "./socket";
import ContextualQaPanel from "./components/ContextualQaPanel";
import RecommendationRail from "./components/RecommendationRail";
import TimelineEventPanel from "./components/TimelineEventPanel";
import { authApi } from "./services/authApi";
import { recommendationApi } from "./services/recommendationApi";
import { viewingProgressApi } from "./services/viewingProgressApi";
import {
    createViewingDurationTracker,
    hasCompletedActivePlayback,
    isVerifiedTitleVideo,
} from "./utils/viewingDurationTracker";
import "./App.css";

const PROGRESS_SNAPSHOT_INTERVAL_MS = 10000;

const formatPlaybackTime = (seconds) => {
    if (!Number.isFinite(seconds)) return "0:00";
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
};

const formatChatTimestamp = (timestamp) => {
    const date = new Date(timestamp);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
};

const mergeChatMessages = (history, current) => {
    const messagesById = new Map();
    [...history, ...current].forEach((message) => {
        messagesById.set(message.id, message);
    });
    return [...messagesById.values()].sort(
        (left, right) => new Date(left.createdAt) - new Date(right.createdAt)
    );
};

const getSynchronizedPosition = (playback, serverTime) => {
    const positionSeconds = Number(playback?.positionSeconds);
    const basePosition = Number.isFinite(positionSeconds)
        ? Math.max(0, positionSeconds)
        : 0;

    if (playback?.state !== "playing" || !Number.isFinite(serverTime)) {
        return basePosition;
    }

    return basePosition + Math.max(0, (Date.now() - serverTime) / 1000);
};

function App() {
    const [authMode, setAuthMode] = useState("signIn");
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isAuthenticated, setIsAuthenticated] = useState(() => Boolean(localStorage.getItem("token")));
    const [authError, setAuthError] = useState("");
    const [connectionStatus, setConnectionStatus] = useState(() =>
        localStorage.getItem("token") ? "Connecting" : "Not connected"
    );
    const [connectionError, setConnectionError] = useState("");
    const [watchSpaces, setWatchSpaces] = useState([]);
    const [listLoading, setListLoading] = useState(false);
    const [listError, setListError] = useState("");
    const [recommendations, setRecommendations] = useState([]);
    const [recommendationsLoading, setRecommendationsLoading] = useState(false);
    const [recommendationsError, setRecommendationsError] = useState("");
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
    const [currentUserId, setCurrentUserId] = useState(null);
    const [identityError, setIdentityError] = useState("");
    const [playbackSpace, setPlaybackSpace] = useState(null);
    const [playbackJoinStatus, setPlaybackJoinStatus] = useState("idle");
    const [playbackState, setPlaybackState] = useState(null);
    const [playbackPosition, setPlaybackPosition] = useState(0);
    const [videoDuration, setVideoDuration] = useState(0);
    const [playbackError, setPlaybackError] = useState("");
    const [playbackNotice, setPlaybackNotice] = useState("");
    const [playbackActionPending, setPlaybackActionPending] = useState(false);
    const [viewingProgressNotice, setViewingProgressNotice] = useState("");
    const [joiningSpaceId, setJoiningSpaceId] = useState("");
    const [chatMessages, setChatMessages] = useState([]);
    const [chatDraft, setChatDraft] = useState("");
    const [chatLoading, setChatLoading] = useState(false);
    const [chatSending, setChatSending] = useState(false);
    const [chatError, setChatError] = useState("");
    const [onlineParticipants, setOnlineParticipants] = useState([]);
    const [presenceNotice, setPresenceNotice] = useState("");
    const [triviaQuestions, setTriviaQuestions] = useState([]);
    const [triviaAnswers, setTriviaAnswers] = useState({});
    const [triviaLoading, setTriviaLoading] = useState(false);
    const [triviaGenerating, setTriviaGenerating] = useState(false);
    const [triviaError, setTriviaError] = useState("");
    const playbackSpaceId = playbackSpace
        ? String(playbackSpace._id || playbackSpace.id || "")
        : null;
    const videoRef = useRef(null);
    const chatEndRef = useRef(null);
    const activeWatchSpaceIdRef = useRef(null);
    const joinAttemptRef = useRef(0);
    const triviaLoadRequestRef = useRef(0);
    const triviaGenerationRequestRef = useRef(0);
    const triviaGeneratingRef = useRef(false);
    const authSubmittingRef = useRef(false);
    const recommendationRequestRef = useRef(0);
    const viewingDurationTrackerRef = useRef(null);
    if (viewingDurationTrackerRef.current == null) {
        viewingDurationTrackerRef.current = createViewingDurationTracker();
    }
    const viewingProgressContextRef = useRef(null);

    const saveViewingProgressSnapshot = useCallback((context, completed = false) => {
        if (
            !context?.loaded ||
            !context.titleId ||
            !isVerifiedTitleVideo(videoRef.current, context.titleId)
        ) {
            return;
        }

        context.enabled = true;
        const pending = context.pendingSnapshot;
        const watchedSeconds = Math.max(
            context.savedWatchedSeconds,
            viewingDurationTrackerRef.current.watchedSeconds,
            pending?.watchedSeconds || 0
        );
        const shouldSend =
            Boolean(pending) ||
            watchedSeconds > context.savedWatchedSeconds ||
            (completed && !context.completed);
        if (!shouldSend) return;

        context.pendingSnapshot = {
            watchedSeconds,
            completed:
                context.completed ||
                completed ||
                Boolean(pending?.completed),
        };
        if (context.writeInProgress) return;

        context.writeInProgress = true;
        const drainSnapshots = async () => {
            while (context.pendingSnapshot) {
                const snapshot = context.pendingSnapshot;
                context.pendingSnapshot = null;
                try {
                    const interaction = await viewingProgressApi.save(
                        context.watchSpaceId,
                        snapshot
                    );
                    const savedSeconds = Number(interaction?.watchedSeconds);
                    context.savedWatchedSeconds = Math.max(
                        context.savedWatchedSeconds,
                        Number.isFinite(savedSeconds)
                            ? savedSeconds
                            : snapshot.watchedSeconds
                    );
                    context.completed ||= snapshot.completed;
                    if (viewingProgressContextRef.current === context) {
                        viewingDurationTrackerRef.current.setMinimumTotal(
                            context.savedWatchedSeconds
                        );
                        setViewingProgressNotice("");
                    }
                } catch {
                    const newerPending = context.pendingSnapshot;
                    context.pendingSnapshot = {
                        watchedSeconds: Math.max(
                            snapshot.watchedSeconds,
                            newerPending?.watchedSeconds || 0
                        ),
                        completed:
                            snapshot.completed ||
                            Boolean(newerPending?.completed),
                    };
                    if (viewingProgressContextRef.current === context) {
                        setViewingProgressNotice(
                            "Viewing progress sync failed; it will retry while this room remains open."
                        );
                    }
                    break;
                }
            }
            context.writeInProgress = false;
        };
        void drainSnapshots();
    }, []);

    const loadViewingProgress = useCallback(async (watchSpaceId) => {
        const context = viewingProgressContextRef.current;
        if (!context || context.watchSpaceId !== watchSpaceId) return;

        try {
            const progress = await viewingProgressApi.get(watchSpaceId);
            if (
                viewingProgressContextRef.current !== context ||
                activeWatchSpaceIdRef.current !== watchSpaceId
            ) {
                return;
            }
            if (
                context.expectedTitleId &&
                String(progress.titleId) !== context.expectedTitleId
            ) {
                throw new Error("The Watch Space Title reference did not match.");
            }

            context.titleId = String(progress.titleId);
            context.loaded = true;
            context.savedWatchedSeconds = Math.max(
                context.savedWatchedSeconds,
                Number(progress.watchedSeconds) || 0
            );
            context.completed ||= progress.completed === true;
            viewingDurationTrackerRef.current.setMinimumTotal(
                context.savedWatchedSeconds
            );

            if (!isVerifiedTitleVideo(videoRef.current, context.titleId)) {
                context.enabled = false;
                setViewingProgressNotice(
                    "Progress tracking is disabled for this unverified demo video."
                );
                return;
            }

            context.enabled = true;
            setViewingProgressNotice("");
            const video = videoRef.current;
            if (
                context.joined &&
                socket.connected &&
                document.visibilityState !== "hidden" &&
                video &&
                !video.paused &&
                !video.seeking &&
                video.readyState >= 2
            ) {
                viewingDurationTrackerRef.current.start(
                    video.currentTime,
                    video.playbackRate
                );
            }
        } catch (error) {
            if (viewingProgressContextRef.current === context) {
                context.loaded = false;
                context.enabled = false;
                setViewingProgressNotice(
                    error.message ||
                        "Progress tracking requires a published Title linked to this Watch Space."
                );
            }
        }
    }, []);

    const isViewingProgressActive = useCallback((video, context) => {
        if (
            !video ||
            !context?.loaded ||
            !context.joined ||
            context.watchSpaceId !== activeWatchSpaceIdRef.current ||
            !socket.connected ||
            document.visibilityState === "hidden" ||
            video.paused ||
            video.seeking ||
            video.readyState < 2 ||
            !isVerifiedTitleVideo(video, context.titleId)
        ) {
            return false;
        }

        context.enabled = true;
        return true;
    }, []);

    const startViewingProgressSegment = useCallback(() => {
        const video = videoRef.current;
        const context = viewingProgressContextRef.current;
        if (!isViewingProgressActive(video, context)) return;

        viewingDurationTrackerRef.current.start(
            video.currentTime,
            video.playbackRate
        );
        setViewingProgressNotice("");
    }, [isViewingProgressActive]);

    const sampleViewingProgress = useCallback(() => {
        const video = videoRef.current;
        const context = viewingProgressContextRef.current;
        const tracker = viewingDurationTrackerRef.current;
        if (!video) return;

        if (!isViewingProgressActive(video, context)) {
            if (tracker.isActive) {
                const mustDiscard =
                    !context?.joined ||
                    !socket.connected ||
                    document.visibilityState === "hidden" ||
                    !isVerifiedTitleVideo(video, context?.titleId);
                if (mustDiscard) {
                    tracker.discardSample();
                } else {
                    tracker.stop(video.currentTime, video.playbackRate);
                }
                saveViewingProgressSnapshot(context);
            } else if (
                !context?.joined ||
                !socket.connected ||
                document.visibilityState === "hidden" ||
                !isVerifiedTitleVideo(video, context?.titleId)
            ) {
                tracker.discardSample();
            }
            return;
        }

        tracker.sample(video.currentTime, video.playbackRate);
    }, [isViewingProgressActive, saveViewingProgressSnapshot]);

    const stopViewingProgressSegment = useCallback((
        clearSegmentProgress = false,
        discardUnobserved = false
    ) => {
        const video = videoRef.current;
        const context = viewingProgressContextRef.current;
        const tracker = viewingDurationTrackerRef.current;
        if (discardUnobserved) {
            tracker.discardSample();
        } else if (tracker.isActive) {
            tracker.stop(video?.currentTime, video?.playbackRate);
        }
        if (clearSegmentProgress) tracker.clearSegmentProgress();
        saveViewingProgressSnapshot(context);
    }, [saveViewingProgressSnapshot]);

    const handleVideoEnded = useCallback(() => {
        const video = videoRef.current;
        const context = viewingProgressContextRef.current;
        const tracker = viewingDurationTrackerRef.current;
        if (tracker.isActive) {
            tracker.stop(video?.currentTime, video?.playbackRate);
        }

        const reachedEndThroughPlayback = hasCompletedActivePlayback(
            video,
            tracker
        );
        if (reachedEndThroughPlayback) {
            saveViewingProgressSnapshot(context, true);
        } else {
            saveViewingProgressSnapshot(context);
        }
    }, [saveViewingProgressSnapshot]);

    const handleVideoPause = useCallback(() => {
        stopViewingProgressSegment();
        if (videoRef.current?.ended) handleVideoEnded();
    }, [handleVideoEnded, stopViewingProgressSegment]);

    const loadTrivia = useCallback(async (watchSpaceId) => {
        if (activeWatchSpaceIdRef.current !== watchSpaceId) return;

        const requestId = ++triviaLoadRequestRef.current;
        const token = localStorage.getItem("token");
        if (!token) {
            setTriviaError("Your session has expired. Sign in again to load trivia.");
            return;
        }

        setTriviaLoading(true);
        setTriviaError("");
        try {
            const response = await fetch(
                `http://localhost:5000/api/watch-spaces/${encodeURIComponent(watchSpaceId)}/trivia`,
                { headers: { Authorization: `Bearer ${token}` } }
            );
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.success) {
                throw new Error(data.message || "Unable to load Watch Space trivia.");
            }
            if (!Array.isArray(data.triviaQuestions)) {
                throw new Error("The server returned an invalid trivia response.");
            }
            if (
                activeWatchSpaceIdRef.current !== watchSpaceId ||
                triviaLoadRequestRef.current !== requestId
            ) {
                return;
            }

            setTriviaQuestions(data.triviaQuestions);
            setTriviaAnswers({});
        } catch (error) {
            if (
                activeWatchSpaceIdRef.current === watchSpaceId &&
                triviaLoadRequestRef.current === requestId
            ) {
                setTriviaError(error.message || "Unable to load Watch Space trivia.");
            }
        } finally {
            if (
                activeWatchSpaceIdRef.current === watchSpaceId &&
                triviaLoadRequestRef.current === requestId
            ) {
                setTriviaLoading(false);
            }
        }
    }, []);

    const requestChatHistory = useCallback((watchSpaceId) => {
        if (activeWatchSpaceIdRef.current !== watchSpaceId) return;

        setChatLoading(true);
        setChatError("");
        socket.timeout(8000).emit(
            "chat:history",
            { watchSpaceId },
            (timeoutError, acknowledgement) => {
                if (activeWatchSpaceIdRef.current !== watchSpaceId) return;

                if (timeoutError) {
                    setChatLoading(false);
                    setChatError("The server did not respond to the chat history request.");
                    return;
                }
                if (!acknowledgement?.success) {
                    setChatLoading(false);
                    setChatError(acknowledgement?.message || "Unable to load chat history.");
                    return;
                }

                setChatLoading(false);
            }
        );
    }, []);

    const requestPlaybackRoomJoin = useCallback((watchSpaceId) => {
        const joinAttempt = ++joinAttemptRef.current;
        setPlaybackJoinStatus("joining");
        setPlaybackError("");
        setJoiningSpaceId(watchSpaceId);

        socket.timeout(8000).emit(
            "watch-space:join",
            { watchSpaceId },
            (timeoutError, acknowledgement) => {
                if (
                    activeWatchSpaceIdRef.current !== watchSpaceId ||
                    joinAttemptRef.current !== joinAttempt
                ) {
                    return;
                }
                setJoiningSpaceId("");

                if (timeoutError) {
                    setPlaybackJoinStatus("failed");
                    setPlaybackError("The server did not respond to the Watch Space join request.");
                    return;
                }
                if (!acknowledgement?.success) {
                    setPlaybackJoinStatus("failed");
                    setPlaybackError(acknowledgement?.message || "Unable to open this Watch Space.");
                    return;
                }

                setPlaybackJoinStatus("joined");
                setPlaybackNotice(acknowledgement.message || "Joined Watch Space.");
                const progressContext = viewingProgressContextRef.current;
                if (progressContext?.watchSpaceId === watchSpaceId) {
                    progressContext.joined = true;
                    loadViewingProgress(watchSpaceId);
                }
                requestChatHistory(watchSpaceId);
                loadTrivia(watchSpaceId);
            }
        );
    }, [loadTrivia, loadViewingProgress, requestChatHistory]);

    useEffect(() => {
        const handleConnect = () => {
            setConnectionStatus("Connected");
            setConnectionError("");
            if (activeWatchSpaceIdRef.current) {
                requestPlaybackRoomJoin(activeWatchSpaceIdRef.current);
            }
        };
        const handleDisconnect = () => {
            stopViewingProgressSegment(false, true);
            if (viewingProgressContextRef.current) {
                viewingProgressContextRef.current.joined = false;
            }
            setConnectionStatus("Disconnected");
            setOnlineParticipants([]);
            setPresenceNotice("Connection lost. Restoring Watch Space presence…");
        };
        const handleConnectError = (error) => {
            stopViewingProgressSegment(false, true);
            if (viewingProgressContextRef.current) {
                viewingProgressContextRef.current.joined = false;
            }
            setConnectionStatus("Connection failed");
            setConnectionError(error.message || "The watch-space server could not be reached.");
        };
        const handlePlaybackState = (data) => {
            if (
                String(data?.watchSpaceId) !== activeWatchSpaceIdRef.current ||
                !data.playback
            ) {
                return;
            }

            setPlaybackPosition(
                getSynchronizedPosition(data.playback, data.serverTime)
            );
            setPlaybackState({
                playback: data.playback,
                action: "state",
                serverTime: data.serverTime,
            });
            setPlaybackError("");
        };
        const handlePlaybackUpdated = (data) => {
            if (
                String(data?.watchSpaceId) !== activeWatchSpaceIdRef.current ||
                !data.playback
            ) {
                return;
            }

            setPlaybackPosition(
                getSynchronizedPosition(data.playback, data.serverTime)
            );
            setPlaybackState({
                playback: data.playback,
                action: data.action,
                serverTime: data.serverTime,
            });
            setPlaybackError("");
        };
        const handleChatMessage = (data) => {
            if (
                String(data?.watchSpaceId) !== activeWatchSpaceIdRef.current ||
                !data.chatMessage?.id
            ) {
                return;
            }

            setChatMessages((current) =>
                mergeChatMessages(current, [data.chatMessage])
            );
        };
        const handleChatHistory = (data) => {
            if (
                String(data?.watchSpaceId) !== activeWatchSpaceIdRef.current ||
                !Array.isArray(data.messages)
            ) {
                return;
            }

            setChatMessages((current) =>
                mergeChatMessages(data.messages, current)
            );
            setChatLoading(false);
            setChatError("");
        };
        const handlePresenceUpdated = (data) => {
            if (
                String(data?.watchSpaceId) !== activeWatchSpaceIdRef.current ||
                !Array.isArray(data.participants)
            ) {
                return;
            }

            setOnlineParticipants(data.participants);
            if (data.change?.participant?.name) {
                const action = data.change.type === "joined" ? "joined" : "left";
                setPresenceNotice(`${data.change.participant.name} ${action} the Watch Space.`);
            }
        };

        socket.on("connect", handleConnect);
        socket.on("disconnect", handleDisconnect);
        socket.on("connect_error", handleConnectError);
        socket.on("playback:state", handlePlaybackState);
        socket.on("playback:updated", handlePlaybackUpdated);
        socket.on("chat:message", handleChatMessage);
        socket.on("chat:history", handleChatHistory);
        socket.on("presence:updated", handlePresenceUpdated);

        return () => {
            socket.off("connect", handleConnect);
            socket.off("disconnect", handleDisconnect);
            socket.off("connect_error", handleConnectError);
            socket.off("playback:state", handlePlaybackState);
            socket.off("playback:updated", handlePlaybackUpdated);
            socket.off("chat:message", handleChatMessage);
            socket.off("chat:history", handleChatHistory);
            socket.off("presence:updated", handlePresenceUpdated);
        };
    }, [
            playbackSpaceId,
            requestPlaybackRoomJoin,
            stopViewingProgressSegment,
    ]);

    useEffect(() => {
            const handleVisibilityChange = () => {
                if (document.visibilityState === "hidden") {
                    stopViewingProgressSegment(false, true);
                } else {
                    startViewingProgressSegment();
                }
            };
            const handlePageHide = () => stopViewingProgressSegment(false, true);

            document.addEventListener("visibilitychange", handleVisibilityChange);
            window.addEventListener("pagehide", handlePageHide);
            return () => {
                document.removeEventListener(
                    "visibilitychange",
                    handleVisibilityChange
                );
                window.removeEventListener("pagehide", handlePageHide);
            };
    }, [startViewingProgressSegment, stopViewingProgressSegment]);

    useEffect(() => {
            if (!playbackSpaceId) return undefined;

            const intervalId = window.setInterval(() => {
                sampleViewingProgress();
                const context = viewingProgressContextRef.current;
                if (context?.watchSpaceId === playbackSpaceId) {
                    saveViewingProgressSnapshot(context);
                }
            }, PROGRESS_SNAPSHOT_INTERVAL_MS);

            return () => window.clearInterval(intervalId);
    }, [
            playbackSpaceId,
            sampleViewingProgress,
            saveViewingProgressSnapshot,
    ]);

    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [chatMessages]);

    useEffect(() => {
        if (!isAuthenticated || currentUserId) return undefined;

        const token = localStorage.getItem("token");
        if (!token) return undefined;

        let cancelled = false;

        const loadCurrentUser = async () => {
            try {
                const response = await fetch("http://localhost:5000/api/auth/me", {
                    headers: { Authorization: `Bearer ${token}` },
                });
                const data = await response.json().catch(() => ({}));

                if (!response.ok || !data.success || !data.user?.id) {
                    throw new Error(data.message || "Unable to verify your account.");
                }
                if (!cancelled) {
                    setCurrentUserId(String(data.user.id));
                    setIdentityError("");
                }
            } catch (error) {
                if (!cancelled) {
                    setIdentityError(error.message || "Unable to verify your account.");
                }
            }
        };

        loadCurrentUser();
        return () => {
            cancelled = true;
        };
    }, [isAuthenticated, currentUserId]);

    const applyPlaybackState = useCallback(() => {
        const video = videoRef.current;
        if (!video || !playbackState || video.readyState < 1) return;

        const position = getSynchronizedPosition(
            playbackState.playback,
            playbackState.serverTime
        );
        video.currentTime = video.duration
            ? Math.min(position, video.duration)
            : position;
        setPlaybackPosition(video.currentTime);

        if (playbackState.playback.state === "playing") {
            video.play().catch(() => {
                setPlaybackError("Your browser blocked synchronized playback. Try pressing Play.");
            });
        } else {
            video.pause();
        }
    }, [playbackState]);

    useEffect(() => {
        applyPlaybackState();
    }, [applyPlaybackState]);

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

    const fetchRecommendations = useCallback(async () => {
        const requestId = recommendationRequestRef.current + 1;
        recommendationRequestRef.current = requestId;
        setRecommendationsLoading(true);
        setRecommendationsError("");

        try {
            const results = await recommendationApi.getRecommendations(10);
            if (recommendationRequestRef.current === requestId) {
                setRecommendations(results);
            }
        } catch (error) {
            if (recommendationRequestRef.current === requestId) {
                setRecommendations([]);
                setRecommendationsError(
                    error.message || "Unable to load recommendations."
                );
            }
        } finally {
            if (recommendationRequestRef.current === requestId) {
                setRecommendationsLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        if (!isAuthenticated) return undefined;
        const loadTimer = window.setTimeout(fetchRecommendations, 0);
        return () => {
            window.clearTimeout(loadTimer);
            recommendationRequestRef.current += 1;
        };
    }, [isAuthenticated, fetchRecommendations]);

    useEffect(() => {
        if (isAuthenticated && localStorage.getItem("token") && !socket.connected) {
            connectSocket();
        }
    }, [isAuthenticated]);

    async function handleSubmit(event) {
        event.preventDefault();
        if (authSubmittingRef.current) return;

        const isRegistering = authMode === "register";
        if (isRegistering && !name.trim()) {
            setAuthError("Enter your name to create an account.");
            return;
        }
        if (isRegistering && password.length < 8) {
            setAuthError("Password must be at least 8 characters long.");
            return;
        }

        authSubmittingRef.current = true;
        setIsSubmitting(true);
        setAuthError("");

        try {
            const data = isRegistering
                ? await authApi.register({ name: name.trim(), email, password })
                : await authApi.signIn({ email, password });

            localStorage.setItem("token", data.token);
            setCurrentUserId(data.user?.id ? String(data.user.id) : null);
            setIsAuthenticated(true);
            setPassword("");
            setConnectionStatus("Connecting");
            setConnectionError("");
            setIdentityError("");
        } catch (error) {
            setAuthError(
                error.message ||
                (isRegistering
                    ? "Unable to create your account right now. Please try again."
                    : "Unable to sign in right now. Please try again.")
            );
        } finally {
            authSubmittingRef.current = false;
            setIsSubmitting(false);
        }
    }

    function switchAuthMode() {
        setAuthMode((current) =>
            current === "signIn" ? "register" : "signIn"
        );
        setPassword("");
        setAuthError("");
    }

    function handleLogout() {
        stopViewingProgressSegment();
        if (viewingProgressContextRef.current) {
            viewingProgressContextRef.current.joined = false;
        }
        socket.disconnect();
        localStorage.removeItem("token");
        joinAttemptRef.current += 1;
        activeWatchSpaceIdRef.current = null;
        viewingProgressContextRef.current = null;
        viewingDurationTrackerRef.current.reset();
        setIsAuthenticated(false);
        setCurrentUserId(null);
        setEmail("");
        setName("");
        setPassword("");
        setAuthError("");
        setConnectionError("");
        setConnectionStatus("Not connected");
        setWatchSpaces([]);
        setListError("");
        recommendationRequestRef.current += 1;
        setRecommendations([]);
        setRecommendationsLoading(false);
        setRecommendationsError("");
        setCreateFeedback(null);
        setJoinFeedback(null);
        setIdentityError("");
        setPlaybackSpace(null);
        setPlaybackJoinStatus("idle");
        setPlaybackState(null);
        setPlaybackPosition(0);
        setVideoDuration(0);
        setPlaybackError("");
        setPlaybackNotice("");
        setPlaybackActionPending(false);
        setViewingProgressNotice("");
        setJoiningSpaceId("");
        setChatMessages([]);
        setChatDraft("");
        setChatLoading(false);
        setChatSending(false);
        setChatError("");
        setOnlineParticipants([]);
        setPresenceNotice("");
        triviaLoadRequestRef.current += 1;
        triviaGenerationRequestRef.current += 1;
        triviaGeneratingRef.current = false;
        setTriviaQuestions([]);
        setTriviaAnswers({});
        setTriviaLoading(false);
        setTriviaGenerating(false);
        setTriviaError("");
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

    function openWatchSpace(space) {
        const watchSpaceId = String(space._id || space.id || "");
        if (!watchSpaceId) {
            setPlaybackError("This Watch Space does not have a valid ID.");
            return;
        }

        stopViewingProgressSegment();
        if (viewingProgressContextRef.current) {
            viewingProgressContextRef.current.joined = false;
        }
        viewingDurationTrackerRef.current.reset();
        const titleRef =
            typeof space.titleRef === "object"
                ? space.titleRef?._id
                : space.titleRef;
        viewingProgressContextRef.current = {
            watchSpaceId,
            expectedTitleId: titleRef ? String(titleRef) : "",
            titleId: null,
            loaded: false,
            enabled: false,
            joined: false,
            savedWatchedSeconds: 0,
            completed: false,
            pendingSnapshot: null,
            writeInProgress: false,
        };
        setViewingProgressNotice("");

        joinAttemptRef.current += 1;
        activeWatchSpaceIdRef.current = watchSpaceId;
        setPlaybackSpace(space);
        setPlaybackJoinStatus("joining");
        setPlaybackState(null);
        setPlaybackPosition(0);
        setVideoDuration(0);
        setPlaybackError("");
        setPlaybackNotice("");
        setJoiningSpaceId(watchSpaceId);
        setChatMessages([]);
        setChatDraft("");
        setChatLoading(false);
        setChatSending(false);
        setChatError("");
        setOnlineParticipants([]);
        setPresenceNotice("");
        triviaLoadRequestRef.current += 1;
        triviaGenerationRequestRef.current += 1;
        triviaGeneratingRef.current = false;
        setTriviaQuestions([]);
        setTriviaAnswers({});
        setTriviaLoading(false);
        setTriviaGenerating(false);
        setTriviaError("");

        if (!socket.connected) {
            setPlaybackJoinStatus("failed");
            setPlaybackError("Socket is not connected yet. Wait for it to connect, then try again.");
            setJoiningSpaceId("");
            return;
        }

        requestPlaybackRoomJoin(watchSpaceId);
    }

    function closePlayback() {
        stopViewingProgressSegment();
        if (viewingProgressContextRef.current) {
            viewingProgressContextRef.current.joined = false;
        }
        viewingProgressContextRef.current = null;
        viewingDurationTrackerRef.current.reset();
        joinAttemptRef.current += 1;
        activeWatchSpaceIdRef.current = null;
        setJoiningSpaceId("");
        setPlaybackSpace(null);
        setPlaybackJoinStatus("idle");
        setPlaybackState(null);
        setPlaybackPosition(0);
        setVideoDuration(0);
        setPlaybackError("");
        setPlaybackNotice("");
        setViewingProgressNotice("");
        setPlaybackActionPending(false);
        setChatMessages([]);
        setChatDraft("");
        setChatLoading(false);
        setChatSending(false);
        setChatError("");
        setOnlineParticipants([]);
        setPresenceNotice("");
        triviaLoadRequestRef.current += 1;
        triviaGenerationRequestRef.current += 1;
        triviaGeneratingRef.current = false;
        setTriviaQuestions([]);
        setTriviaAnswers({});
        setTriviaLoading(false);
        setTriviaGenerating(false);
        setTriviaError("");
    }

    function sendChatMessage(event) {
        event.preventDefault();
        const watchSpaceId = activeWatchSpaceIdRef.current;
        const message = chatDraft.trim();
        if (!watchSpaceId || chatSending) return;
        if (!message) {
            setChatError("Enter a message before sending.");
            return;
        }
        if (message.length > 500) {
            setChatError("Messages must be 500 characters or fewer.");
            return;
        }
        if (!socket.connected) {
            setChatError("Socket disconnected. Reconnect before sending a message.");
            return;
        }

        setChatSending(true);
        setChatError("");
        socket.timeout(8000).emit(
            "chat:send",
            { watchSpaceId, message },
            (timeoutError, acknowledgement) => {
                if (activeWatchSpaceIdRef.current !== watchSpaceId) return;
                setChatSending(false);
                if (timeoutError) {
                    setChatError("The server did not respond to your message.");
                    return;
                }
                if (!acknowledgement?.success) {
                    setChatError(acknowledgement?.message || "Unable to send your message.");
                    return;
                }

                setChatDraft("");
            }
        );
    }

    async function generateTrivia() {
        const watchSpaceId = activeWatchSpaceIdRef.current;
        if (!watchSpaceId || triviaGeneratingRef.current) return;

        const token = localStorage.getItem("token");
        if (!token) {
            setTriviaError("Your session has expired. Sign in again to generate trivia.");
            return;
        }

        triviaLoadRequestRef.current += 1;
        const requestId = ++triviaGenerationRequestRef.current;
        triviaGeneratingRef.current = true;
        setTriviaGenerating(true);
        setTriviaError("");
        try {
            const response = await fetch(
                `http://localhost:5000/api/watch-spaces/${encodeURIComponent(watchSpaceId)}/trivia/generate`,
                {
                    method: "POST",
                    headers: { Authorization: `Bearer ${token}` },
                }
            );
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.success) {
                throw new Error(data.message || "Unable to generate trivia.");
            }
            if (!Array.isArray(data.triviaQuestions)) {
                throw new Error("The server returned an invalid trivia response.");
            }
            if (
                activeWatchSpaceIdRef.current !== watchSpaceId ||
                triviaGenerationRequestRef.current !== requestId
            ) {
                return;
            }

            setTriviaQuestions(data.triviaQuestions);
            setTriviaAnswers({});
        } catch (error) {
            if (
                activeWatchSpaceIdRef.current === watchSpaceId &&
                triviaGenerationRequestRef.current === requestId
            ) {
                setTriviaError(error.message || "Unable to generate trivia.");
            }
        } finally {
            if (
                activeWatchSpaceIdRef.current === watchSpaceId &&
                triviaGenerationRequestRef.current === requestId
            ) {
                triviaGeneratingRef.current = false;
                setTriviaGenerating(false);
            }
        }
    }

    function sendPlaybackControl(action, requestedPosition = playbackPosition) {
        if (playbackJoinStatus !== "joined" || !isPlaybackHost) return;
        if (!socket.connected) {
            setPlaybackError("Socket disconnected. Reconnect before controlling playback.");
            return;
        }

        const watchSpaceId = String(playbackSpace._id || playbackSpace.id);
        const currentVideoPosition = videoRef.current?.currentTime;
        const positionSeconds = Math.max(
            0,
            Number(
                action === "seek" || !Number.isFinite(currentVideoPosition)
                    ? requestedPosition
                    : currentVideoPosition
            ) || 0
        );
        setPlaybackActionPending(true);
        setPlaybackError("");

        socket.timeout(8000).emit(
            "playback:control",
            { watchSpaceId, action, positionSeconds },
            (timeoutError, acknowledgement) => {
                setPlaybackActionPending(false);
                if (activeWatchSpaceIdRef.current !== watchSpaceId) return;

                if (timeoutError) {
                    setPlaybackError("The server did not respond to the playback command.");
                    return;
                }
                if (!acknowledgement?.success) {
                    setPlaybackError(acknowledgement?.message || "Playback command was rejected.");
                    return;
                }

                setPlaybackError("");
            }
        );
    }

    const playbackHostId = typeof playbackSpace?.hostUserId === "object"
        ? playbackSpace.hostUserId?._id || playbackSpace.hostUserId?.id
        : playbackSpace?.hostUserId;
    const isPlaybackHost = Boolean(
        currentUserId &&
        playbackHostId &&
        String(currentUserId) === String(playbackHostId)
    );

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
                    {identityError && (
                        <p className="dashboard-alert" role="alert">
                            {identityError} Playback controls will remain disabled until your identity is verified.
                        </p>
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
                                <h2 id="spaces-heading">Your Watch Spaces</h2>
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
                                        <button
                                            className="open-space-button"
                                            type="button"
                                            onClick={() => openWatchSpace(space)}
                                            disabled={joiningSpaceId === String(space._id || space.id)}
                                        >
                                            {joiningSpaceId === String(space._id || space.id)
                                                ? "Opening…"
                                                : playbackSpace?._id === (space._id || space.id) ||
                                                    playbackSpace?.id === (space._id || space.id)
                                                    ? "Open player"
                                                    : "Open player"}
                                        </button>
                                    </article>
                                ))}
                            </div>
                        )}
                    </section>

                    <RecommendationRail
                        recommendations={recommendations}
                        loading={recommendationsLoading}
                        error={recommendationsError}
                        onRetry={fetchRecommendations}
                    />

                    {playbackSpace && (
                        <section className="playback-panel" aria-labelledby="playback-heading">
                            <div className="playback-heading">
                                <div>
                                    <p className="section-kicker">WATCH TOGETHER</p>
                                    <h2 id="playback-heading">{playbackSpace.roomName}</h2>
                                    <p className="playback-subtitle">
                                        Authorized demo preview · muted for synchronized autoplay
                                    </p>
                                </div>
                                <button className="refresh-button" type="button" onClick={closePlayback}>
                                    Close player
                                </button>
                            </div>
                            {playbackJoinStatus === "joining" && (
                                <div className="playback-message" role="status" aria-live="polite">
                                    <span className="button-spinner" aria-hidden="true" /> Joining Watch Space…
                                </div>
                            )}
                            {playbackJoinStatus === "failed" && (
                                <div className="playback-message playback-error" role="alert">
                                    {playbackError}
                                </div>
                            )}
                            {playbackJoinStatus === "joined" && (
                                <>
                                    <div className="video-frame">
                                        <video
                                            ref={videoRef}
                                            src="https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4"
                                            preload="metadata"
                                            playsInline
                                            muted
                                            onLoadedMetadata={applyPlaybackState}
                                            onDurationChange={(event) => setVideoDuration(event.currentTarget.duration || 0)}
                                            onPlaying={startViewingProgressSegment}
                                            onTimeUpdate={(event) => {
                                                setPlaybackPosition(event.currentTarget.currentTime);
                                                sampleViewingProgress();
                                            }}
                                            onPause={handleVideoPause}
                                            onWaiting={stopViewingProgressSegment}
                                            onSeeking={() => stopViewingProgressSegment(true)}
                                            onSeeked={startViewingProgressSegment}
                                            onEnded={handleVideoEnded}
                                            onError={() => {
                                                stopViewingProgressSegment();
                                                setPlaybackError("The authorized demo video could not be loaded.");
                                            }}
                                        />
                                    </div>
                                    {viewingProgressNotice && (
                                        <p className="playback-hint" role="status">
                                            {viewingProgressNotice}
                                        </p>
                                    )}
                                    <div className="playback-controls">
                                        <div className="playback-buttons">
                                            <button
                                                className="primary-button playback-button"
                                                type="button"
                                                onClick={() => sendPlaybackControl("play")}
                                                disabled={!isPlaybackHost || !playbackState || connectionStatus !== "Connected" || playbackActionPending}
                                            >
                                                Play
                                            </button>
                                            <button
                                                className="secondary-button playback-button"
                                                type="button"
                                                onClick={() => sendPlaybackControl("pause")}
                                                disabled={!isPlaybackHost || !playbackState || connectionStatus !== "Connected" || playbackActionPending}
                                            >
                                                Pause
                                            </button>
                                        </div>
                                        <label className="seek-control" htmlFor="playback-seek">
                                            <span>Seek</span>
                                            <input
                                                id="playback-seek"
                                                type="range"
                                                min="0"
                                                max={videoDuration || 0}
                                                step="0.1"
                                                value={Math.min(playbackPosition, videoDuration || 0)}
                                                onChange={(event) => setPlaybackPosition(Number(event.target.value))}
                                                onPointerUp={(event) => sendPlaybackControl("seek", event.currentTarget.value)}
                                                onKeyUp={(event) => sendPlaybackControl("seek", event.currentTarget.value)}
                                                disabled={!isPlaybackHost || !playbackState || connectionStatus !== "Connected" || playbackActionPending || !videoDuration}
                                            />
                                            <span className="playback-time">
                                                {formatPlaybackTime(playbackPosition)} / {formatPlaybackTime(videoDuration)}
                                            </span>
                                        </label>
                                    </div>
                                    {!isPlaybackHost && (
                                        <p className="playback-hint" role="status">
                                            Only the Watch Space host can control playback. You’ll receive their updates here.
                                        </p>
                                    )}
                                    {!playbackState && (
                                        <p className="playback-hint" role="status">
                                            Waiting for the current playback state…
                                        </p>
                                    )}
                                    {playbackNotice && (
                                        <p className="playback-hint" role="status">{playbackNotice}</p>
                                    )}
                                    {playbackError && (
                                        <p className="message message-error" role="alert">{playbackError}</p>
                                    )}
                                    <section className="presence-panel" aria-labelledby="presence-heading">
                                        <div className="presence-heading">
                                            <div>
                                                <p className="section-kicker">IN THE ROOM</p>
                                                <h3 id="presence-heading">Online participants</h3>
                                            </div>
                                            <span className="presence-count">
                                                {onlineParticipants.length} online
                                            </span>
                                        </div>
                                        {presenceNotice && (
                                            <p className="presence-notice" role="status" aria-live="polite">
                                                {presenceNotice}
                                            </p>
                                        )}
                                        {onlineParticipants.length > 0 ? (
                                            <ul className="presence-list">
                                                {onlineParticipants.map((participant) => (
                                                    <li className="presence-participant" key={participant.userId}>
                                                        <span className="presence-person">
                                                            <strong>{participant.name}</strong>
                                                            <span>{participant.role}</span>
                                                        </span>
                                                        <span className="presence-status">
                                                            <span aria-hidden="true" />
                                                            Online
                                                        </span>
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : (
                                            <p className="presence-empty" role="status">
                                                {connectionStatus === "Connected"
                                                    ? "Waiting for the participant list…"
                                                    : "Participants will appear when the connection is restored."}
                                            </p>
                                        )}
                                    </section>
                                    <section className="chat-panel" aria-labelledby="chat-heading">
                                        <div className="chat-heading">
                                            <div>
                                                <p className="section-kicker">ROOM CONVERSATION</p>
                                                <h3 id="chat-heading">Watch Space chat</h3>
                                            </div>
                                            <span className="chat-count">{chatMessages.length} messages</span>
                                        </div>
                                        <div className="chat-messages" aria-live="polite" aria-relevant="additions">
                                            {chatLoading && chatMessages.length === 0 && (
                                                <p className="chat-empty" role="status">Loading recent messages…</p>
                                            )}
                                            {!chatLoading && chatMessages.length === 0 && (
                                                <p className="chat-empty">No messages yet. Start the conversation.</p>
                                            )}
                                            {chatMessages.map((chatMessage) => (
                                                <article className="chat-message" key={chatMessage.id}>
                                                    <div className="chat-message-meta">
                                                        <strong>{chatMessage.senderName}</strong>
                                                        <time dateTime={chatMessage.createdAt}>
                                                            {formatChatTimestamp(chatMessage.createdAt)}
                                                        </time>
                                                    </div>
                                                    <p>{chatMessage.message}</p>
                                                </article>
                                            ))}
                                            <div ref={chatEndRef} />
                                        </div>
                                        <form className="chat-composer" onSubmit={sendChatMessage}>
                                            <label htmlFor="chat-message">Message</label>
                                            <textarea
                                                id="chat-message"
                                                value={chatDraft}
                                                onChange={(event) => setChatDraft(event.target.value)}
                                                maxLength={500}
                                                rows={2}
                                                placeholder="Say something to your watch party…"
                                                disabled={chatSending || playbackJoinStatus !== "joined"}
                                                required
                                            />
                                            <div className="chat-composer-footer">
                                                <span>{chatDraft.length}/500</span>
                                                <button
                                                    className="primary-button playback-button"
                                                    type="submit"
                                                    disabled={
                                                        chatSending ||
                                                        playbackJoinStatus !== "joined" ||
                                                        !chatDraft.trim() ||
                                                        connectionStatus !== "Connected"
                                                    }
                                                >
                                                    {chatSending ? "Sending…" : "Send message"}
                                                </button>
                                            </div>
                                            {chatError && (
                                                <p className="message message-error" role="alert">{chatError}</p>
                                            )}
                                        </form>
                                    </section>
                                    <section className="trivia-panel" aria-labelledby="trivia-heading">
                                        <div className="trivia-heading">
                                            <div>
                                                <p className="section-kicker">TIMELINE-BASED AI</p>
                                                <h3 id="trivia-heading">Watch Space trivia</h3>
                                                <p>Test what you noticed in the story so far.</p>
                                            </div>
                                            <button
                                                className="primary-button playback-button"
                                                type="button"
                                                onClick={generateTrivia}
                                                disabled={
                                                    triviaGenerating ||
                                                    triviaLoading ||
                                                    playbackJoinStatus !== "joined"
                                                }
                                            >
                                                {triviaGenerating ? "Generating…" : "Generate Trivia"}
                                            </button>
                                        </div>
                                        {triviaLoading && (
                                            <p className="trivia-state" role="status" aria-live="polite">
                                                <span className="button-spinner" aria-hidden="true" />
                                                Loading saved trivia…
                                            </p>
                                        )}
                                        {triviaError && (
                                            <p className="message message-error" role="alert">{triviaError}</p>
                                        )}
                                        {!triviaLoading && !triviaError && triviaQuestions.length === 0 && (
                                            <p className="trivia-empty">
                                                No trivia questions yet. Generate questions from this Watch Space’s timeline.
                                            </p>
                                        )}
                                        {triviaQuestions.length > 0 && (
                                            <ol className="trivia-list">
                                                {triviaQuestions.map((question, index) => {
                                                    const questionKey = question._id
                                                        ? String(question._id)
                                                        : `${playbackSpaceId}-${index}`;
                                                    const selectedAnswer = triviaAnswers[questionKey];
                                                    const hasAnswered = selectedAnswer !== undefined;
                                                    const isCorrect = selectedAnswer === question.correctAnswer;

                                                    return (
                                                        <li className="trivia-question" key={questionKey}>
                                                            <div className="trivia-question-heading">
                                                                <h4>{question.question}</h4>
                                                                <time>
                                                                    {formatPlaybackTime(question.timestampSeconds)}
                                                                </time>
                                                            </div>
                                                            <fieldset className="trivia-choices">
                                                                <legend className="visually-hidden">
                                                                    Choose an answer for question {index + 1}
                                                                </legend>
                                                                {question.choices.map((choice, choiceIndex) => {
                                                                    const choiceId = `${questionKey}-choice-${choiceIndex}`;
                                                                    const isSelected = selectedAnswer === choice;
                                                                    const isCorrectChoice =
                                                                        hasAnswered && choice === question.correctAnswer;

                                                                    return (
                                                                        <label
                                                                            className={[
                                                                                "trivia-choice",
                                                                                isSelected ? "trivia-choice-selected" : "",
                                                                                isCorrectChoice ? "trivia-choice-correct" : "",
                                                                                isSelected && !isCorrect ? "trivia-choice-incorrect" : "",
                                                                            ].filter(Boolean).join(" ")}
                                                                            htmlFor={choiceId}
                                                                            key={choiceId}
                                                                        >
                                                                            <input
                                                                                id={choiceId}
                                                                                type="radio"
                                                                                name={`trivia-${questionKey}`}
                                                                                value={choice}
                                                                                checked={isSelected}
                                                                                onChange={() => setTriviaAnswers((current) => ({
                                                                                    ...current,
                                                                                    [questionKey]: choice,
                                                                                }))}
                                                                            />
                                                                            <span>{choice}</span>
                                                                        </label>
                                                                    );
                                                                })}
                                                            </fieldset>
                                                            {hasAnswered && (
                                                                <div
                                                                    className={`trivia-feedback ${isCorrect ? "trivia-feedback-correct" : "trivia-feedback-incorrect"}`}
                                                                    role="status"
                                                                >
                                                                    <strong>
                                                                        {isCorrect ? "Correct!" : "Not quite."}
                                                                    </strong>
                                                                    <p>{question.explanation}</p>
                                                                </div>
                                                            )}
                                                        </li>
                                                    );
                                                })}
                                            </ol>
                                        )}
                                    </section>
                                    <ContextualQaPanel
                                        key={playbackSpaceId}
                                        watchSpaceId={playbackSpaceId}
                                        playbackPosition={playbackPosition}
                                    />
                                    <TimelineEventPanel
                                        key={`timeline-${playbackSpaceId}`}
                                        watchSpaceId={playbackSpaceId}
                                    />
                                </>
                            )}
                        </section>
                    )}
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
                    <section
                        className="access-panel"
                        aria-label={authMode === "register" ? "Create account" : "Sign in"}
                    >
                        <>
                            <div className="panel-heading">
                                <span className="panel-kicker">
                                    {authMode === "register" ? "JOIN WATCH SPACES" : "WELCOME BACK"}
                                </span>
                                <h2>
                                    {authMode === "register"
                                        ? "Create your account"
                                        : "Sign in to your space"}
                                </h2>
                                <p>
                                    {authMode === "register"
                                        ? "Create an account to start watching together."
                                        : "Your next movie night is just around the corner."}
                                </p>
                            </div>
                            <form className="login-form" onSubmit={handleSubmit}>
                                {authMode === "register" && (
                                    <div className="field">
                                        <label htmlFor="name">Name</label>
                                        <input
                                            autoComplete="name"
                                            id="name"
                                            name="name"
                                            type="text"
                                            value={name}
                                            onChange={(event) => setName(event.target.value)}
                                            placeholder="Your name"
                                            required
                                            disabled={isSubmitting}
                                        />
                                    </div>
                                )}
                                <div className="field">
                                    <label htmlFor="email">Email address</label>
                                    <input
                                        autoComplete={authMode === "register" ? "email" : "username"}
                                        id="email"
                                        name="email"
                                        type="email"
                                        value={email}
                                        onChange={(event) => setEmail(event.target.value)}
                                        placeholder="you@example.com"
                                        required
                                        disabled={isSubmitting}
                                    />
                                </div>
                                <div className="field">
                                    <label htmlFor="password">Password</label>
                                    <input
                                        autoComplete="current-password"
                                        id="password"
                                        name="password"
                                        type="password"
                                        autoComplete={
                                            authMode === "register"
                                                ? "new-password"
                                                : "current-password"
                                        }
                                        value={password}
                                        onChange={(event) => setPassword(event.target.value)}
                                        placeholder={
                                            authMode === "register"
                                                ? "At least 8 characters"
                                                : "Enter your password"
                                        }
                                        minLength={authMode === "register" ? 8 : undefined}
                                        required
                                        disabled={isSubmitting}
                                    />
                                </div>
                                {authError && (
                                    <p className="message message-error" role="alert">{authError}</p>
                                )}
                                <button className="primary-button" type="submit" disabled={isSubmitting}>
                                    {isSubmitting ? (
                                        <>
                                            <span className="button-spinner" aria-hidden="true" />
                                            {authMode === "register" ? "Creating account…" : "Signing you in…"}
                                        </>
                                    ) : (
                                        <>
                                            {authMode === "register" ? "Create account" : "Enter your space"}
                                            <span aria-hidden="true">↗</span>
                                        </>
                                    )}
                                </button>
                            </form>
                            <p className="auth-mode-prompt">
                                {authMode === "register"
                                    ? "Already have an account?"
                                    : "New to Watch Spaces?"}
                                <button
                                    className="auth-mode-toggle"
                                    type="button"
                                    onClick={switchAuthMode}
                                    disabled={isSubmitting}
                                >
                                    {authMode === "register" ? "Sign in" : "Create account"}
                                </button>
                            </p>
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
