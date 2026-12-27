const assert = require("node:assert/strict");
const { test } = require("node:test");
const mongoose = require("mongoose");
const ChatMessage = require("../src/models/ChatMessage");
const User = require("../src/models/User");
const WatchSpace = require("../src/models/WatchSpace");
const registerChatHandlers = require("../src/sockets/chatSocket");

const watchSpaceId = new mongoose.Types.ObjectId().toString();
const memberUserId = new mongoose.Types.ObjectId().toString();
const outsiderUserId = new mongoose.Types.ObjectId().toString();
const roomName = `watch-space:${watchSpaceId}`;

const createHarness = () => {
    const originalFindSpace = WatchSpace.findById;
    const originalFindUser = User.findById;
    const originalCreateMessage = ChatMessage.create;
    const originalFindMessages = ChatMessage.find;
    const broadcasts = [];
    const sockets = [];
    const persistedMessages = [];
    const watchSpace = {
        _id: watchSpaceId,
        participantIds: [memberUserId],
        status: "live",
    };
    let connectionHandler;
    let nextMessageId = 1;

    WatchSpace.findById = async (id) =>
        String(id) === watchSpaceId ? watchSpace : null;
    User.findById = async (id) =>
        String(id) === memberUserId ? { name: "A Watcher" } : null;
    ChatMessage.create = async (message) => {
        const savedMessage = {
            _id: String(nextMessageId++),
            ...message,
            createdAt: new Date(),
        };
        persistedMessages.push(savedMessage);
        return savedMessage;
    };
    ChatMessage.find = (filter) => {
        let results = persistedMessages.filter(
            (message) =>
                String(message.watchSpaceId) === String(filter.watchSpaceId)
        );

        return {
            sort() {
                results = [...results].sort(
                    (left, right) =>
                        right.createdAt - left.createdAt ||
                        Number(right._id) - Number(left._id)
                );
                return this;
            },
            limit(count) {
                results = results.slice(0, count);
                return this;
            },
            lean: async () => results,
        };
    };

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
    registerChatHandlers(io);

    const connect = (userId, joined = true) => {
        const handlers = new Map();
        const emitted = [];
        const socket = {
            data: { userId },
            rooms: new Set(joined ? [roomName] : [`socket-${sockets.length + 1}`]),
            on(event, handler) {
                handlers.set(event, handler);
            },
            emit(event, data) {
                emitted.push({ event, data });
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
        broadcasts,
        connect,
        persistedMessages,
        restore() {
            WatchSpace.findById = originalFindSpace;
            User.findById = originalFindUser;
            ChatMessage.create = originalCreateMessage;
            ChatMessage.find = originalFindMessages;
        },
    };
};

test("authorized members persist and broadcast messages to their room", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const member = harness.connect(memberUserId);

    const acknowledgement = await member.trigger("chat:send", {
        watchSpaceId,
        message: "  Hello everyone!  ",
    });

    assert.equal(acknowledgement.success, true);
    assert.equal(harness.persistedMessages.length, 1);
    assert.equal(harness.persistedMessages[0].senderId, memberUserId);
    assert.equal(harness.persistedMessages[0].senderName, "A Watcher");
    assert.equal(harness.persistedMessages[0].message, "Hello everyone!");
    assert.equal(harness.broadcasts.length, 1);
    assert.equal(harness.broadcasts[0].room, roomName);
    assert.equal(harness.broadcasts[0].event, "chat:message");
});

test("non-members cannot send messages or retrieve room history", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const outsider = harness.connect(outsiderUserId);

    const sendAcknowledgement = await outsider.trigger("chat:send", {
        watchSpaceId,
        message: "This should not be stored.",
    });
    const historyAcknowledgement = await outsider.trigger("chat:history", {
        watchSpaceId,
    });

    assert.equal(sendAcknowledgement.success, false);
    assert.match(sendAcknowledgement.message, /not a member/);
    assert.equal(historyAcknowledgement.success, false);
    assert.match(historyAcknowledgement.message, /not a member/);
    assert.equal(harness.persistedMessages.length, 0);
    assert.equal(outsider.emitted.length, 0);
});

test("members must have joined the socket room before using chat", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const member = harness.connect(memberUserId, false);

    const acknowledgement = await member.trigger("chat:send", {
        watchSpaceId,
        message: "Not joined.",
    });

    assert.equal(acknowledgement.success, false);
    assert.match(acknowledgement.message, /Join this Watch Space/);
    assert.equal(harness.persistedMessages.length, 0);
});

test("empty and oversized messages are rejected", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const member = harness.connect(memberUserId);

    for (const message of ["", "   ", "x".repeat(501)]) {
        const acknowledgement = await member.trigger("chat:send", {
            watchSpaceId,
            message,
        });
        assert.equal(acknowledgement.success, false);
    }

    assert.equal(harness.persistedMessages.length, 0);
    assert.equal(harness.broadcasts.length, 0);
});

test("members receive recent persisted chat history in chronological order", async (t) => {
    const harness = createHarness();
    t.after(harness.restore);
    const member = harness.connect(memberUserId);

    await member.trigger("chat:send", {
        watchSpaceId,
        message: "First message",
    });
    await member.trigger("chat:send", {
        watchSpaceId,
        message: "Second message",
    });
    const acknowledgement = await member.trigger("chat:history", {
        watchSpaceId,
    });
    const historyEvent = member.emitted.find(
        (event) => event.event === "chat:history"
    );

    assert.equal(acknowledgement.success, true);
    assert.ok(historyEvent);
    assert.deepEqual(
        historyEvent.data.messages.map((message) => message.message),
        ["First message", "Second message"]
    );
    assert.equal(historyEvent.data.messages[0].senderName, "A Watcher");
    assert.ok(historyEvent.data.messages[0].createdAt);
});
