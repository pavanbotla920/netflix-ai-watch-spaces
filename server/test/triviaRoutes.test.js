const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const TimelineEvent = require("../src/models/TimelineEvent");
const TriviaQuestion = require("../src/models/TriviaQuestion");
const User = require("../src/models/User");
const WatchSpace = require("../src/models/WatchSpace");
const watchSpaceRoutes = require("../src/routes/watchSpaceRoutes");
const {
    generateTrivia,
    TriviaGenerationError,
} = require("../src/services/triviaGenerationService");

const TEST_SECRET = "trivia-route-tests-only";
const TEST_API_KEY = "test-gemini-api-key";
process.env.JWT_SECRET = TEST_SECRET;

const ownerUserId = new mongoose.Types.ObjectId().toString();
const adminUserId = new mongoose.Types.ObjectId().toString();
const memberUserId = new mongoose.Types.ObjectId().toString();
const outsiderUserId = new mongoose.Types.ObjectId().toString();
const watchSpaceId = new mongoose.Types.ObjectId().toString();
const otherWatchSpaceId = new mongoose.Types.ObjectId().toString();
const timelineEvents = Array.from({ length: 3 }, (_, index) => ({
    _id: new mongoose.Types.ObjectId(),
    watchSpaceId,
    timestampSeconds: (index + 1) * 30,
    title: `Event ${index + 1}`,
    description: `A character does a documented action ${index + 1}.`,
    category: "plot",
}));

const createQuestions = (events = timelineEvents) =>
    Array.from({ length: 5 }, (_, index) => {
        const source = events[index % events.length];
        const choices = [
            `Answer ${index + 1}`,
            `Alternative ${index + 1}A`,
            `Alternative ${index + 1}B`,
            `Alternative ${index + 1}C`,
        ];
        return {
            question: `Question ${index + 1}?`,
            choices,
            correctAnswer: choices[0],
            explanation: `The event supports answer ${index + 1}.`,
            sourceTimelineEventIds: [String(source._id)],
            timestampSeconds: source.timestampSeconds,
        };
    });

const providerResponse = (questions) => ({
    candidates: [{
        content: {
            parts: [{ text: JSON.stringify({ questions }) }],
        },
    }],
});

const createHarness = async (t, { events = timelineEvents } = {}) => {
    const originalUserFindById = User.findById;
    const originalWatchSpaceFindById = WatchSpace.findById;
    const originalTimelineEventFind = TimelineEvent.find;
    const originalInsertMany = TriviaQuestion.insertMany;
    const originalTriviaFind = TriviaQuestion.find;
    const originalFetch = globalThis.fetch;
    const originalApiKey = process.env.GEMINI_API_KEY;
    const originalModel = process.env.GEMINI_MODEL;
    const users = new Map([
        [ownerUserId, { role: "viewer" }],
        [adminUserId, { role: "admin" }],
        [memberUserId, { role: "viewer" }],
    ]);
    const watchSpaces = new Map([
        [watchSpaceId, {
            _id: watchSpaceId,
            hostUserId: ownerUserId,
            participantIds: [ownerUserId, memberUserId],
        }],
        [otherWatchSpaceId, {
            _id: otherWatchSpaceId,
            hostUserId: memberUserId,
            participantIds: [memberUserId],
        }],
    ]);
    const savedQuestions = [];

    process.env.GEMINI_API_KEY = TEST_API_KEY;
    process.env.GEMINI_MODEL = "test-model";

    User.findById = (id) => ({
        select: async () => users.get(String(id)) || null,
    });
    WatchSpace.findById = async (id) => watchSpaces.get(String(id)) || null;
    TimelineEvent.find = (filter) => ({
        sort() {
            return this;
        },
        lean: async () =>
            events.filter(
                (event) => String(event.watchSpaceId) === String(filter.watchSpaceId)
            ),
    });
    TriviaQuestion.insertMany = async (questions) => {
        const saved = questions.map((question, index) => ({
            ...question,
            _id: new mongoose.Types.ObjectId(),
            createdAt: new Date(Date.now() + index),
        }));
        savedQuestions.push(...saved);
        return saved;
    };
    TriviaQuestion.find = () => ({
        sort() {
            return this;
        },
        lean: async () => savedQuestions,
    });

    const app = express();
    app.use(express.json());
    app.use("/api/watch-spaces", watchSpaceRoutes);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");

    t.after(async () => {
        await new Promise((resolve) => server.close(resolve));
        User.findById = originalUserFindById;
        WatchSpace.findById = originalWatchSpaceFindById;
        TimelineEvent.find = originalTimelineEventFind;
        TriviaQuestion.insertMany = originalInsertMany;
        TriviaQuestion.find = originalTriviaFind;
        globalThis.fetch = originalFetch;
        if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = originalApiKey;
        if (originalModel === undefined) delete process.env.GEMINI_MODEL;
        else process.env.GEMINI_MODEL = originalModel;
    });

    const request = async (userId, path, options = {}) => {
        const token = userId ? jwt.sign({ id: userId }, TEST_SECRET) : null;
        const response = await originalFetch(
            `http://127.0.0.1:${server.address().port}${path}`,
            {
                ...options,
                headers: {
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    ...(options.body ? { "Content-Type": "application/json" } : {}),
                    ...options.headers,
                },
            }
        );
        return { status: response.status, body: await response.json() };
    };

    return { request, savedQuestions };
};

const generatePath = `/api/watch-spaces/${watchSpaceId}/trivia/generate`;
const triviaPath = `/api/watch-spaces/${watchSpaceId}/trivia`;

test("owner uses mocked Gemini response and saves five validated questions", async (t) => {
    const harness = await createHarness(t);
    const questions = createQuestions();
    let providerCallCount = 0;
    globalThis.fetch = async (url, options) => {
        providerCallCount += 1;
        assert.match(url, /models\/test-model:generateContent$/);
        assert.equal(options.headers["x-goog-api-key"], TEST_API_KEY);
        assert.equal(options.method, "POST");
        return {
            ok: true,
            json: async () => providerResponse(questions),
        };
    };

    const response = await harness.request(ownerUserId, generatePath, {
        method: "POST",
    });

    assert.equal(response.status, 201);
    assert.equal(providerCallCount, 1);
    assert.equal(response.body.count, 5);
    assert.equal(response.body.triviaQuestions.length, 5);
    assert.equal(harness.savedQuestions.length, 5);
    assert.equal(response.body.triviaQuestions[0].choices.length, 4);
    assert.equal(
        response.body.triviaQuestions[0].watchSpaceId,
        watchSpaceId
    );
});

test("trivia prompt separates natural user wording from machine-readable field names", async (t) => {
    const harness = await createHarness(t);
    const events = timelineEvents.map((event, index) => ({
        ...event,
        timestampSeconds: index * 2,
    }));
    const questions = createQuestions(events);
    questions[0].question = "What is the title of the event at 0 seconds?";
    questions[0].explanation = "The event title identifies the opening scene.";

    globalThis.fetch = async (_url, options) => {
        const prompt = JSON.parse(options.body).contents[0].parts[0].text;
        assert.match(prompt, /natural, user-facing language/i);
        assert.match(prompt, /such as 'at 0 seconds'/i);
        assert.match(prompt, /machine-readable output only/i);
        return {
            ok: true,
            json: async () => providerResponse(questions),
        };
    };

    const result = await generateTrivia(events);

    assert.equal(result[0].question, "What is the title of the event at 0 seconds?");
    assert.equal(result[0].explanation, "The event title identifies the opening scene.");
    assert.equal(result[0].timestampSeconds, 0);
    assert.deepEqual(result[0].sourceTimelineEventIds, [String(events[0]._id)]);
});

test("trivia rejects internal field names in user-facing question and explanation text", async (t) => {
    const harness = await createHarness(t);
    const cases = [
        {
            question: "What happens at timestampSeconds 0?",
            explanation: "The timeline supports this answer.",
        },
        {
            question: "What happens at 0 seconds?",
            explanation: "sourceEventId points to the supporting record.",
        },
    ];

    for (const invalidWording of cases) {
        const questions = createQuestions();
        questions[0] = { ...questions[0], ...invalidWording };
        globalThis.fetch = async () => ({
            ok: true,
            json: async () => providerResponse(questions),
        });

        await assert.rejects(
            generateTrivia(timelineEvents),
            (error) =>
                error instanceof TriviaGenerationError &&
                error.statusCode === 502 &&
                error.code === "INVALID_QUESTION"
        );
    }
});

test("admin may generate trivia for another user's Watch Space", async (t) => {
    const harness = await createHarness(t, {
        events: timelineEvents.map((event) => ({
            ...event,
            watchSpaceId: otherWatchSpaceId,
        })),
    });
    globalThis.fetch = async () => ({
        ok: true,
        json: async () => providerResponse(createQuestions()),
    });

    const response = await harness.request(
        adminUserId,
        `/api/watch-spaces/${otherWatchSpaceId}/trivia/generate`,
        { method: "POST" }
    );

    assert.equal(response.status, 201);
    assert.equal(response.body.count, 5);
});

test("fewer than three events returns 422 without calling Gemini", async (t) => {
    const harness = await createHarness(t, {
        events: timelineEvents.slice(0, 2),
    });
    let providerCallCount = 0;
    globalThis.fetch = async () => {
        providerCallCount += 1;
        throw new Error("Provider must not be called");
    };

    const response = await harness.request(ownerUserId, generatePath, {
        method: "POST",
    });

    assert.equal(response.status, 422);
    assert.equal(providerCallCount, 0);
    assert.equal(harness.savedQuestions.length, 0);
});

test("missing Gemini API key returns a safe configuration error", async (t) => {
    const harness = await createHarness(t);
    delete process.env.GEMINI_API_KEY;
    let providerCallCount = 0;
    globalThis.fetch = async () => {
        providerCallCount += 1;
        throw new Error("Provider must not be called");
    };

    const response = await harness.request(ownerUserId, generatePath, {
        method: "POST",
    });

    assert.equal(response.status, 503);
    assert.match(response.body.message, /GEMINI_API_KEY/);
    assert.equal(JSON.stringify(response.body).includes(TEST_API_KEY), false);
    assert.equal(providerCallCount, 0);
});

test("invalid Gemini JSON is rejected without saving questions", async (t) => {
    const harness = await createHarness(t);
    globalThis.fetch = async () => ({
        ok: true,
        json: async () => ({
            candidates: [{ content: { parts: [{ text: "not JSON" }] } }],
        }),
    });

    const response = await harness.request(ownerUserId, generatePath, {
        method: "POST",
    });

    assert.equal(response.status, 502);
    assert.match(response.body.message, /invalid JSON/i);
    assert.equal(harness.savedQuestions.length, 0);
});

test("Gemini provider errors are returned without exposing provider details", async (t) => {
    const harness = await createHarness(t);
    const originalConsoleError = console.error;
    const logEntries = [];
    console.error = (...args) => logEntries.push(args);
    globalThis.fetch = async () => ({
        ok: false,
        status: 500,
        json: async () => ({
            error: {
                code: 500,
                status: "INTERNAL",
                message: `Sensitive ${TEST_API_KEY} Bearer provider-secret`,
            },
        }),
    });

    let response;
    try {
        response = await harness.request(ownerUserId, generatePath, {
            method: "POST",
        });
    } finally {
        console.error = originalConsoleError;
    }

    assert.equal(response.status, 502);
    assert.equal(JSON.stringify(response.body).includes(TEST_API_KEY), false);
    assert.equal(harness.savedQuestions.length, 0);
    assert.equal(logEntries.length, 1);
    assert.equal(logEntries[0][0], "Gemini provider request failed:");
    assert.equal(logEntries[0][1].httpStatus, 500);
    assert.equal(logEntries[0][1].providerStatus, "INTERNAL");
    assert.equal(logEntries[0][1].providerCode, 500);
    assert.equal(logEntries[0][1].providerMessage.includes(TEST_API_KEY), false);
    assert.equal(logEntries[0][1].providerMessage.includes("provider-secret"), false);
});

test("Gemini request timeout is converted to a safe timeout error", async (t) => {
    const originalApiKey = process.env.GEMINI_API_KEY;
    const originalModel = process.env.GEMINI_MODEL;
    process.env.GEMINI_API_KEY = TEST_API_KEY;
    process.env.GEMINI_MODEL = "test-model";
    t.after(() => {
        if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = originalApiKey;
        if (originalModel === undefined) delete process.env.GEMINI_MODEL;
        else process.env.GEMINI_MODEL = originalModel;
    });

    await assert.rejects(
        generateTrivia(timelineEvents, {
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
            error instanceof TriviaGenerationError &&
            error.statusCode === 504 &&
            error.code === "PROVIDER_TIMEOUT"
    );
});

test("source event IDs outside the requested Watch Space are rejected", async (t) => {
    const harness = await createHarness(t);
    const questions = createQuestions();
    questions[0].sourceTimelineEventIds = [
        new mongoose.Types.ObjectId().toString(),
    ];
    globalThis.fetch = async () => ({
        ok: true,
        json: async () => providerResponse(questions),
    });

    const response = await harness.request(ownerUserId, generatePath, {
        method: "POST",
    });

    assert.equal(response.status, 502);
    assert.match(response.body.message, /unknown timeline event/i);
    assert.equal(harness.savedQuestions.length, 0);
});

test("non-owner viewers cannot generate trivia", async (t) => {
    const harness = await createHarness(t);
    let providerCallCount = 0;
    globalThis.fetch = async () => {
        providerCallCount += 1;
        throw new Error("Provider must not be called");
    };

    const response = await harness.request(memberUserId, generatePath, {
        method: "POST",
    });

    assert.equal(response.status, 403);
    assert.equal(providerCallCount, 0);
});

test("unauthenticated users cannot generate or retrieve trivia", async (t) => {
    const harness = await createHarness(t);

    const generateResponse = await harness.request(null, generatePath, {
        method: "POST",
    });
    const retrieveResponse = await harness.request(null, triviaPath);

    assert.equal(generateResponse.status, 401);
    assert.equal(retrieveResponse.status, 401);
});

test("authenticated Watch Space members can retrieve saved questions", async (t) => {
    const harness = await createHarness(t);
    harness.savedQuestions.push({ question: "Saved question?" });

    const response = await harness.request(memberUserId, triviaPath);

    assert.equal(response.status, 200);
    assert.equal(response.body.count, 1);
    assert.equal(response.body.triviaQuestions[0].question, "Saved question?");
});

test("non-members cannot retrieve Watch Space trivia", async (t) => {
    const harness = await createHarness(t);

    const response = await harness.request(outsiderUserId, triviaPath);

    assert.equal(response.status, 403);
});
