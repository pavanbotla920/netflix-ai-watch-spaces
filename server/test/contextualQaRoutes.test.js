const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const TimelineEvent = require("../src/models/TimelineEvent");
const WatchSpace = require("../src/models/WatchSpace");
const watchSpaceRoutes = require("../src/routes/watchSpaceRoutes");
const {
    answerWatchSpaceQuestion,
    ContextualQaError,
} = require("../src/services/contextualQaService");

const TEST_SECRET = "contextual-qa-route-tests-only";
const TEST_API_KEY = "contextual-qa-test-key";
process.env.JWT_SECRET = TEST_SECRET;

const ownerUserId = new mongoose.Types.ObjectId().toString();
const memberUserId = new mongoose.Types.ObjectId().toString();
const outsiderUserId = new mongoose.Types.ObjectId().toString();
const watchSpaceId = new mongoose.Types.ObjectId().toString();
const anotherWatchSpaceId = new mongoose.Types.ObjectId().toString();
const eventIds = Array.from({ length: 3 }, () =>
    new mongoose.Types.ObjectId().toString()
);
const timelineEvents = [
    {
        _id: eventIds[0],
        watchSpaceId,
        timestampSeconds: 30,
        title: "The key is discovered",
        description: "Maya finds a brass key beneath the desk.",
        category: "plot",
    },
    {
        _id: eventIds[1],
        watchSpaceId,
        timestampSeconds: 60,
        title: "The door opens",
        description: "Maya uses the brass key to open the locked door.",
        category: "plot",
    },
    {
        _id: eventIds[2],
        watchSpaceId,
        timestampSeconds: 90,
        title: "A message appears",
        description: "A note is found inside the room.",
        category: "plot",
    },
    {
        _id: new mongoose.Types.ObjectId().toString(),
        watchSpaceId: anotherWatchSpaceId,
        timestampSeconds: 45,
        title: "Private room event",
        description: "This event belongs to a different Watch Space.",
        category: "plot",
    },
];

const providerResponse = (result) => ({
    candidates: [{
        content: {
            parts: [{ text: JSON.stringify(result) }],
        },
    }],
});

const createHarness = async (t, { events = timelineEvents } = {}) => {
    const originalWatchSpaceFindById = WatchSpace.findById;
    const originalTimelineEventFind = TimelineEvent.find;
    const originalFetch = globalThis.fetch;
    const originalApiKey = process.env.GEMINI_API_KEY;
    const originalModel = process.env.GEMINI_MODEL;
    let timelineQueryCount = 0;
    const watchSpaces = new Map([
        [watchSpaceId, {
            _id: watchSpaceId,
            hostUserId: ownerUserId,
            participantIds: [ownerUserId, memberUserId],
        }],
        [anotherWatchSpaceId, {
            _id: anotherWatchSpaceId,
            hostUserId: new mongoose.Types.ObjectId().toString(),
            participantIds: [],
        }],
    ]);

    process.env.GEMINI_API_KEY = TEST_API_KEY;
    process.env.GEMINI_MODEL = "test-model";
    WatchSpace.findById = async (id) => watchSpaces.get(String(id)) || null;
    TimelineEvent.find = (filter) => {
        timelineQueryCount += 1;
        assert.equal(String(filter.watchSpaceId), watchSpaceId);
        assert.ok(Number.isFinite(filter.timestampSeconds?.$lte));
        return {
            sort(sortOrder) {
                assert.deepEqual(sortOrder, { timestampSeconds: -1, _id: -1 });
                return this;
            },
            limit(maxEvents) {
                assert.equal(maxEvents, 20);
                return this;
            },
            lean: async () =>
                events
                    .filter(
                        (event) =>
                            String(event.watchSpaceId) === String(filter.watchSpaceId) &&
                            event.timestampSeconds <= filter.timestampSeconds.$lte
                    )
                    .sort(
                        (left, right) =>
                            right.timestampSeconds - left.timestampSeconds
                    )
                    .slice(0, 20),
        };
    };

    const app = express();
    app.use(express.json());
    app.use("/api/watch-spaces", watchSpaceRoutes);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");

    t.after(async () => {
        await new Promise((resolve) => server.close(resolve));
        WatchSpace.findById = originalWatchSpaceFindById;
        TimelineEvent.find = originalTimelineEventFind;
        globalThis.fetch = originalFetch;
        if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = originalApiKey;
        if (originalModel === undefined) delete process.env.GEMINI_MODEL;
        else process.env.GEMINI_MODEL = originalModel;
    });

    const request = async (userId, path, body) => {
        const token = userId ? jwt.sign({ id: userId }, TEST_SECRET) : null;
        const response = await originalFetch(
            `http://127.0.0.1:${server.address().port}${path}`,
            {
                method: body ? "POST" : "GET",
                headers: {
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    ...(body ? { "Content-Type": "application/json" } : {}),
                },
                ...(body ? { body: JSON.stringify(body) } : {}),
            }
        );
        return { status: response.status, body: await response.json() };
    };

    return {
        request,
        getTimelineQueryCount: () => timelineQueryCount,
    };
};

const qaPath = `/api/watch-spaces/${watchSpaceId}/qa`;
const questionBody = {
    question: "Why was the door able to open?",
    timestampSeconds: 60,
};
const expectedAnswer = {
    answer: "Maya used the brass key she had found beneath the desk.",
    citations: [{
        timelineEventId: eventIds[1],
        timestampSeconds: 60,
    }],
};

test("a Watch Space member gets an answer grounded in events up to playback time", async (t) => {
    const harness = await createHarness(t);
    let providerCallCount = 0;
    globalThis.fetch = async (url, options) => {
        providerCallCount += 1;
        assert.match(url, /models\/test-model:generateContent$/);
        assert.equal(options.method, "POST");
        assert.equal(options.headers["x-goog-api-key"], TEST_API_KEY);
        const requestBody = JSON.parse(options.body);
        const prompt = requestBody.contents[0].parts[0].text;
        assert.match(prompt, /Why was the door able to open\?/);
        assert.match(prompt, /The door opens/);
        assert.doesNotMatch(prompt, /A message appears|Private room event/);
        return { ok: true, json: async () => providerResponse(expectedAnswer) };
    };

    const response = await harness.request(memberUserId, qaPath, questionBody);

    assert.equal(response.status, 200);
    assert.equal(providerCallCount, 1);
    assert.equal(response.body.success, true);
    assert.equal(response.body.answer, expectedAnswer.answer);
    assert.deepEqual(response.body.citations, [{
        timelineEventId: eventIds[1],
        timestampSeconds: 60,
        title: "The door opens",
    }]);
    assert.equal(harness.getTimelineQueryCount(), 1);
});

test("the Watch Space owner can ask contextual questions", async (t) => {
    const harness = await createHarness(t);
    globalThis.fetch = async () => ({
        ok: true,
        json: async () => providerResponse(expectedAnswer),
    });

    const response = await harness.request(ownerUserId, qaPath, questionBody);

    assert.equal(response.status, 200);
});

test("no timeline context at the playback position returns 422 without calling Gemini", async (t) => {
    const harness = await createHarness(t);
    let providerCallCount = 0;
    globalThis.fetch = async () => {
        providerCallCount += 1;
        throw new Error("Gemini must not be called");
    };

    const response = await harness.request(memberUserId, qaPath, {
        question: "What happened?",
        timestampSeconds: 10,
    });

    assert.equal(response.status, 422);
    assert.equal(providerCallCount, 0);
});

test("invalid questions and playback positions are rejected before retrieval", async (t) => {
    const harness = await createHarness(t);
    let providerCallCount = 0;
    globalThis.fetch = async () => {
        providerCallCount += 1;
        throw new Error("Gemini must not be called");
    };

    for (const body of [
        { question: "  ", timestampSeconds: 60 },
        { question: "x".repeat(501), timestampSeconds: 60 },
        { question: "What happened?", timestampSeconds: -1 },
        { question: "What happened?", timestampSeconds: "60" },
    ]) {
        const response = await harness.request(memberUserId, qaPath, body);
        assert.equal(response.status, 400);
    }
    assert.equal(harness.getTimelineQueryCount(), 0);
    assert.equal(providerCallCount, 0);
});

test("non-members cannot access contextual Q&A and unauthenticated users receive 401", async (t) => {
    const harness = await createHarness(t);
    const unauthenticated = await harness.request(null, qaPath, questionBody);
    const nonMember = await harness.request(outsiderUserId, qaPath, questionBody);
    const adminNonMember = await harness.request(
        new mongoose.Types.ObjectId().toString(),
        `/api/watch-spaces/${anotherWatchSpaceId}/qa`,
        questionBody
    );

    assert.equal(unauthenticated.status, 401);
    assert.equal(nonMember.status, 403);
    assert.equal(adminNonMember.status, 403);
    assert.equal(harness.getTimelineQueryCount(), 0);
});

test("invalid and out-of-scope citations are rejected", async (t) => {
    const harness = await createHarness(t);
    const invalidResults = [
        { answer: "An answer.", citations: [] },
        {
            answer: "An answer.",
            citations: [{
                timelineEventId: new mongoose.Types.ObjectId().toString(),
                timestampSeconds: 60,
            }],
        },
        {
            answer: "An answer.",
            citations: [{
                timelineEventId: eventIds[0],
                timestampSeconds: 60,
            }],
        },
    ];

    for (const result of invalidResults) {
        globalThis.fetch = async () => ({
            ok: true,
            json: async () => providerResponse(result),
        });
        const response = await harness.request(memberUserId, qaPath, questionBody);
        assert.equal(response.status, 502);
    }
});

test("missing Gemini configuration returns a safe response without calling the provider", async (t) => {
    const harness = await createHarness(t);
    delete process.env.GEMINI_API_KEY;
    let providerCallCount = 0;
    globalThis.fetch = async () => {
        providerCallCount += 1;
        throw new Error("Gemini must not be called");
    };

    const response = await harness.request(memberUserId, qaPath, questionBody);

    assert.equal(response.status, 503);
    assert.match(response.body.message, /GEMINI_API_KEY/);
    assert.equal(JSON.stringify(response.body).includes(TEST_API_KEY), false);
    assert.equal(providerCallCount, 0);
});

test("malformed Gemini JSON and provider errors are safely reported", async (t) => {
    const harness = await createHarness(t);
    globalThis.fetch = async () => ({
        ok: true,
        json: async () => ({
            candidates: [{ content: { parts: [{ text: "not JSON" }] } }],
        }),
    });
    const malformed = await harness.request(memberUserId, qaPath, questionBody);
    assert.equal(malformed.status, 502);

    globalThis.fetch = async () => ({
        ok: false,
        status: 429,
        json: async () => ({
            error: {
                message: `Provider failure ${TEST_API_KEY} Bearer private-token`,
            },
        }),
    });
    const originalConsoleError = console.error;
    const logEntries = [];
    console.error = (...args) => logEntries.push(args);
    let providerError;
    try {
        providerError = await harness.request(memberUserId, qaPath, questionBody);
    } finally {
        console.error = originalConsoleError;
    }

    assert.equal(providerError.status, 502);
    assert.doesNotMatch(JSON.stringify(providerError.body), /private-token|test-key/);
    assert.equal(logEntries.length, 1);
    assert.equal(logEntries[0][1].httpStatus, 429);
    assert.doesNotMatch(JSON.stringify(logEntries), /private-token|test-key/);
});

test("Gemini timeouts become a safe gateway timeout", async (t) => {
    const originalApiKey = process.env.GEMINI_API_KEY;
    const originalModel = process.env.GEMINI_MODEL;
    const originalTimelineEventFind = TimelineEvent.find;
    process.env.GEMINI_API_KEY = TEST_API_KEY;
    process.env.GEMINI_MODEL = "test-model";
    TimelineEvent.find = () => ({
        sort() {
            return this;
        },
        limit() {
            return this;
        },
        lean: async () => [timelineEvents[0]],
    });
    t.after(() => {
        TimelineEvent.find = originalTimelineEventFind;
        if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = originalApiKey;
        if (originalModel === undefined) delete process.env.GEMINI_MODEL;
        else process.env.GEMINI_MODEL = originalModel;
    });

    await assert.rejects(
        answerWatchSpaceQuestion({
            watchSpaceId,
            question: questionBody.question,
            timestampSeconds: questionBody.timestampSeconds,
            timeoutMs: 5,
            fetchImpl: (_url, { signal }) =>
                new Promise((_resolve, reject) => {
                    signal.addEventListener(
                        "abort",
                        () => reject(new Error("aborted")),
                        { once: true }
                    );
                }),
        }),
        (error) =>
            error instanceof ContextualQaError &&
            error.statusCode === 504 &&
            error.code === "PROVIDER_TIMEOUT"
    );
});
