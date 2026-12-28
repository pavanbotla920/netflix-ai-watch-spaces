const assert = require("node:assert/strict");
const { test } = require("node:test");
const mongoose = require("mongoose");
const WatchSpace = require("../src/models/WatchSpace");
const registerPlaybackHandlers = require("../src/sockets/playbackSocket");

const watchSpaceId = new mongoose.Types.ObjectId().toString();
const hostUserId = new mongoose.Types.ObjectId().toString();
const participantUserId = new mongoose.Types.ObjectId().toString();
const outsiderUserId = new mongoose.Types.ObjectId().toString();
const roomName = `watch-space:${watchSpaceId}`;

const createHarness = (overrides = {}) => {
    const originalFindById = WatchSpace.findById;
    const broadcasts = [];
    const sockets = [];
    let connectionHandler;
    let saveCount = 0;
    const watchSpace = {
        _id: watchSpaceId,
        hostUserId,
        participantIds: overrides.participantIds || [
            hostUserId,
            participantUserId,
        ],
        status: "scheduled",
        playback: {
            state: "paused",
            positionSeconds: 12,
            startedAt: null,
            ...overrides.playback,
        },
        async save() {
            saveCount += 1;
        },
    };

    WatchSpace.findById = async (id) =>
        String(id) === watchSpaceId ? watchSpace : null;

    const io = {
        on(event, handler) {
            if (event === "connection") connectionHandler = handler;
        },
        to(room) {
            return {
                emit(event, data) {
                    broadcasts.push({ room, event, data });
                },
            };
        },
    };
    registerPlaybackHandlers(io, (socket, id) =>
        socket.join(`watch-space:${id}`)
    );

    const connect = (userId) => {
        const handlers = new Map();
        const emitted = [];
        const socket = {
            data: { userId },
            rooms: new Set([`socket-${sockets.length + 1}`]),
            on(event, handler) {
                handlers.set(event, handler);
            },
            emit(event, data) {
                emitted.push({ event, data });
            },
            async join(room) {
                this.rooms.add(room);
            },
            trigger(event, data) {
                const handler = handlers.get(event);
                assert.equal(typeof handler, "function", `Missing handler: ${event}`);

                return new Promise((resolve, reject) => {
                    Promise.resolve(handler(data, resolve)).catch(reject);
                });
            },
            emitted,
        };

        connectionHandler(socket);
        sockets.push(socket);
        return socket;
    };

    return {
        watchSpace,
        broadcasts,
        connect,
        get saveCount() {
            return saveCount;
        },
        restore() {
            WatchSpace.findById = originalFindById;
        },
    };
};

const joinWatchSpace = async (socket) =>
    socket.trigger("watch-space:join", { watchSpaceId });

const controlPlayback = async (socket, action, positionSeconds) =>
    socket.trigger("playback:control", {
        watchSpaceId,
        action,
        positionSeconds,
    });

test("host can play and broadcasts a timestamped playback state", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const host = harness.connect(hostUserId);

    assert.equal((await joinWatchSpace(host)).success, true);
    const acknowledgement = await controlPlayback(host, "play", 12.5);

    assert.equal(acknowledgement.success, true);
    assert.equal(harness.watchSpace.playback.state, "playing");
    assert.equal(harness.watchSpace.playback.positionSeconds, 12.5);
    assert.ok(harness.watchSpace.playback.startedAt instanceof Date);
    assert.equal(harness.broadcasts.at(-1).event, "playback:updated");
    assert.equal(harness.broadcasts.at(-1).data.action, "play");
});

test("Watch Space owner can reopen and control their room if absent from participantIds", async (t) => {
    const harness = createHarness({ participantIds: [participantUserId] });
    t.after(harness.restore);
    const host = harness.connect(hostUserId);

    const joinAcknowledgement = await joinWatchSpace(host);
    const controlAcknowledgement = await controlPlayback(host, "pause", 12);

    assert.equal(joinAcknowledgement.success, true);
    assert.equal(controlAcknowledgement.success, true);
    assert.equal(host.rooms.has(roomName), true);
    assert.equal(harness.watchSpace.playback.state, "paused");
    assert.equal(harness.watchSpace.playback.positionSeconds, 12);
});

test("host pause persists the latest position and clears the play anchor", async (t) => {
    const harness = createHarness({
        playback: {
            state: "playing",
            positionSeconds: 10,
            startedAt: new Date(Date.now() - 5000),
        },
    });
    t.after(harness.restore);
    const host = harness.connect(hostUserId);

    await joinWatchSpace(host);
    const acknowledgement = await controlPlayback(host, "pause", 15.25);

    assert.equal(acknowledgement.success, true);
    assert.equal(harness.watchSpace.playback.state, "paused");
    assert.equal(harness.watchSpace.playback.positionSeconds, 15.25);
    assert.equal(harness.watchSpace.playback.startedAt, null);
    assert.equal(harness.broadcasts.at(-1).data.playback.positionSeconds, 15.25);
});

test("host can seek and resets the active play anchor", async (t) => {
    const harness = createHarness({
        playback: {
            state: "playing",
            positionSeconds: 10,
            startedAt: new Date(Date.now() - 5000),
        },
    });
    t.after(harness.restore);
    const host = harness.connect(hostUserId);

    await joinWatchSpace(host);
    const acknowledgement = await controlPlayback(host, "seek", 90.75);

    assert.equal(acknowledgement.success, true);
    assert.equal(harness.watchSpace.playback.positionSeconds, 90.75);
    assert.ok(harness.watchSpace.playback.startedAt instanceof Date);
    assert.equal(harness.broadcasts.at(-1).data.action, "seek");
});

test("non-host members cannot control playback", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const participant = harness.connect(participantUserId);

    assert.equal((await joinWatchSpace(participant)).success, true);
    const acknowledgement = await controlPlayback(participant, "pause", 5);

    assert.equal(acknowledgement.success, false);
    assert.match(acknowledgement.message, /Only the host/);
    assert.equal(harness.saveCount, 0);
    assert.equal(harness.broadcasts.length, 0);
});

test("non-members cannot join or control playback", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const outsider = harness.connect(outsiderUserId);

    const joinAcknowledgement = await joinWatchSpace(outsider);
    const controlAcknowledgement = await controlPlayback(outsider, "play", 0);

    assert.equal(joinAcknowledgement.success, false);
    assert.match(joinAcknowledgement.message, /not a member/);
    assert.equal(controlAcknowledgement.success, false);
    assert.match(controlAcknowledgement.message, /not a member/);
    assert.equal(outsider.rooms.has(roomName), false);
    assert.equal(harness.saveCount, 0);
});

test("host must join the socket room before controlling playback", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const host = harness.connect(hostUserId);

    const acknowledgement = await controlPlayback(host, "play", 12);

    assert.equal(acknowledgement.success, false);
    assert.match(acknowledgement.message, /Join this Watch Space/);
    assert.equal(harness.saveCount, 0);
});

test("rejects missing, negative, non-finite, and non-number seek positions", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const host = harness.connect(hostUserId);
    await joinWatchSpace(host);

    for (const positionSeconds of [-1, Number.NaN, Number.POSITIVE_INFINITY, "20", null, undefined]) {
        const acknowledgement = await controlPlayback(host, "seek", positionSeconds);
        assert.equal(acknowledgement.success, false);
        assert.match(acknowledgement.message, /Invalid playback position/);
    }

    assert.equal(harness.saveCount, 0);
});

test("reconnecting members receive the current playing position", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const host = harness.connect(hostUserId);
    await joinWatchSpace(host);
    assert.equal((await controlPlayback(host, "play", 30)).success, true);
    harness.watchSpace.playback.startedAt = new Date(Date.now() - 5000);

    const reconnectingParticipant = harness.connect(participantUserId);
    const acknowledgement = await joinWatchSpace(reconnectingParticipant);
    const stateEvent = reconnectingParticipant.emitted.find(
        (event) => event.event === "playback:state"
    );

    assert.equal(acknowledgement.success, true);
    assert.ok(stateEvent);
    assert.equal(stateEvent.data.playback.state, "playing");
    assert.ok(stateEvent.data.playback.positionSeconds >= 34.5);
    assert.equal(reconnectingParticipant.rooms.has(roomName), true);
});
