const assert = require("node:assert/strict");
const { test } = require("node:test");
const mongoose = require("mongoose");
const User = require("../src/models/User");
const WatchSpace = require("../src/models/WatchSpace");
const registerPlaybackHandlers = require("../src/sockets/playbackSocket");
const registerPresenceHandlers = require("../src/sockets/presenceSocket");

const firstSpaceId = new mongoose.Types.ObjectId().toString();
const secondSpaceId = new mongoose.Types.ObjectId().toString();
const firstUserId = new mongoose.Types.ObjectId().toString();
const secondUserId = new mongoose.Types.ObjectId().toString();
const outsiderId = new mongoose.Types.ObjectId().toString();

const createHarness = () => {
    const originalFindSpace = WatchSpace.findById;
    const originalFindUser = User.findById;
    const sockets = [];
    const broadcasts = [];
    const connectionHandlers = [];
    const watchSpaces = new Map([
        [firstSpaceId, {
            _id: firstSpaceId,
            participantIds: [firstUserId, secondUserId],
            hostUserId: firstUserId,
            status: "live",
            playback: { state: "paused", positionSeconds: 0 },
        }],
        [secondSpaceId, {
            _id: secondSpaceId,
            participantIds: [firstUserId, secondUserId],
            hostUserId: firstUserId,
            status: "live",
            playback: { state: "paused", positionSeconds: 0 },
        }],
    ]);
    const users = new Map([
        [firstUserId, { name: "First Viewer", role: "host", email: "private@example.com" }],
        [secondUserId, { name: "Second Viewer", role: "viewer", email: "private@example.com" }],
    ]);

    WatchSpace.findById = async (id) => watchSpaces.get(String(id)) || null;
    User.findById = (id) => ({
        select: async (fields) => {
            assert.equal(fields, "name role");
            return users.get(String(id)) || null;
        },
    });

    const io = {
        on(event, handler) {
            if (event === "connection") connectionHandlers.push(handler);
        },
        to(room) {
            return {
                emit(event, data) {
                    broadcasts.push({ room, event, data });
                    for (const socket of sockets) {
                        if (socket.rooms.has(room)) socket.emit(event, data);
                    }
                },
            };
        },
    };
    const joinWatchSpaceWithPresence = registerPresenceHandlers(io);
    registerPlaybackHandlers(io, joinWatchSpaceWithPresence);

    const connect = (userId) => {
        const handlers = new Map();
        const emitted = [];
        const socket = {
            id: `socket-${sockets.length + 1}`,
            data: { userId },
            rooms: new Set(),
            emitted,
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
            disconnect() {
                handlers.get("disconnect")?.("client namespace disconnect");
                for (const room of this.rooms) {
                    if (room.startsWith("watch-space:")) this.rooms.delete(room);
                }
            },
        };

        connectionHandlers.forEach((handler) => handler(socket));
        sockets.push(socket);
        return socket;
    };

    return {
        broadcasts,
        connect,
        restore() {
            WatchSpace.findById = originalFindSpace;
            User.findById = originalFindUser;
        },
    };
};

const joinWatchSpace = (socket, watchSpaceId) =>
    socket.trigger("watch-space:join", { watchSpaceId });

const presenceEvents = (socket) =>
    socket.emitted.filter((event) => event.event === "presence:updated");

test("newly joined members receive the current presence snapshot and safe profile fields", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const firstUser = harness.connect(firstUserId);
    const secondUser = harness.connect(secondUserId);

    assert.equal((await joinWatchSpace(firstUser, firstSpaceId)).success, true);
    assert.equal((await joinWatchSpace(secondUser, firstSpaceId)).success, true);

    const snapshot = presenceEvents(secondUser).at(-1).data;
    assert.equal(snapshot.watchSpaceId, firstSpaceId);
    assert.deepEqual(
        snapshot.participants.map(({ userId, name, role }) => ({ userId, name, role })),
        [
            { userId: firstUserId, name: "First Viewer", role: "host" },
            { userId: secondUserId, name: "Second Viewer", role: "viewer" },
        ]
    );
    assert.equal(JSON.stringify(snapshot).includes("email"), false);
    assert.equal(snapshot.change.type, "joined");
    assert.equal(snapshot.change.participant.userId, secondUserId);
});

test("disconnect broadcasts a participant leave after the socket's last presence", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const firstUser = harness.connect(firstUserId);
    const secondUser = harness.connect(secondUserId);
    await joinWatchSpace(firstUser, firstSpaceId);
    await joinWatchSpace(secondUser, firstSpaceId);

    secondUser.disconnect();

    const latestUpdate = harness.broadcasts
        .filter((event) => event.event === "presence:updated")
        .at(-1);
    assert.equal(latestUpdate.data.participants.length, 1);
    assert.equal(latestUpdate.data.participants[0].userId, firstUserId);
    assert.equal(latestUpdate.data.change.type, "left");
    assert.equal(latestUpdate.data.change.participant.userId, secondUserId);
});

test("a participant with multiple sockets stays online until the final socket disconnects", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const firstTab = harness.connect(firstUserId);
    const secondTab = harness.connect(firstUserId);
    await joinWatchSpace(firstTab, firstSpaceId);
    await joinWatchSpace(secondTab, firstSpaceId);

    assert.equal(presenceEvents(secondTab).at(-1).data.participants.length, 1);
    secondTab.disconnect();
    let latestUpdate = harness.broadcasts
        .filter((event) => event.event === "presence:updated")
        .at(-1);
    assert.equal(latestUpdate.data.participants.length, 1);
    assert.equal(latestUpdate.data.change, null);

    firstTab.disconnect();
    latestUpdate = harness.broadcasts
        .filter((event) => event.event === "presence:updated")
        .at(-1);
    assert.equal(latestUpdate.data.participants.length, 0);
    assert.equal(latestUpdate.data.change.type, "left");
});

test("presence is isolated between Watch Spaces", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const firstUser = harness.connect(firstUserId);
    const secondUser = harness.connect(secondUserId);

    await joinWatchSpace(firstUser, firstSpaceId);
    await joinWatchSpace(secondUser, secondSpaceId);

    const secondUserSnapshot = presenceEvents(secondUser).at(-1).data;
    assert.equal(secondUserSnapshot.watchSpaceId, secondSpaceId);
    assert.deepEqual(
        secondUserSnapshot.participants.map((participant) => participant.userId),
        [secondUserId]
    );
    assert.equal(
        harness.broadcasts.some(
            ({ room, event }) =>
                room === `watch-space:${firstSpaceId}` &&
                event === "presence:updated" &&
                secondUser.rooms.has(room)
        ),
        false
    );
});

test("non-members cannot join or receive Watch Space presence", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const outsider = harness.connect(outsiderId);

    const acknowledgement = await joinWatchSpace(outsider, firstSpaceId);

    assert.equal(acknowledgement.success, false);
    assert.match(acknowledgement.message, /not a member/);
    assert.equal(presenceEvents(outsider).length, 0);
    assert.equal(
        harness.broadcasts.some(({ event }) => event === "presence:updated"),
        false
    );
});
