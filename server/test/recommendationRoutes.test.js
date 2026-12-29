const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Interaction = require("../src/models/Interaction");
const Title = require("../src/models/Title");
const recommendationRoutes = require("../src/routes/recommendationRoutes");

const TEST_SECRET = "recommendation-route-tests-only";
const requesterId = new mongoose.Types.ObjectId();
const otherUserId = new mongoose.Types.ObjectId();
const historyTitleId = new mongoose.Types.ObjectId();
const candidateTitleId = new mongoose.Types.ObjectId();
const additionalCandidateTitles = Array.from({ length: 11 }, (_, index) => ({
    _id: new mongoose.Types.ObjectId(),
    name: `Additional Drama ${index}`,
    genres: ["Drama"],
    durationSeconds: 100,
    isPublished: true,
}));

const makeQuery = (results) => ({
    select() {
        return this;
    },
    lean: async () => results,
});

const createHarness = async (t, { candidateCount = 1 } = {}) => {
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalTitleFind = Title.find;
    const originalInteractionFind = Interaction.find;
    process.env.JWT_SECRET = TEST_SECRET;

    Title.find = (filter) => {
        assert.deepEqual(filter, { isPublished: true });
        return makeQuery([
            {
                _id: historyTitleId,
                name: "Known Drama",
                genres: ["Drama"],
                durationSeconds: 100,
                isPublished: true,
                videoAsset: { provider: "private-provider", assetKey: "private-key" },
            },
            ...[
                {
                _id: candidateTitleId,
                name: "Recommended Drama",
                genres: ["Drama"],
                durationSeconds: 100,
                isPublished: true,
                videoAsset: { provider: "private-provider", assetKey: "private-key" },
                },
                ...additionalCandidateTitles,
            ].slice(0, candidateCount),
        ]);
    };

    const interactionQueries = [];
    Interaction.find = (filter) => {
        interactionQueries.push(filter);
        assert.equal(String(filter.userId), String(requesterId));
        return makeQuery([{
            userId: requesterId,
            titleId: historyTitleId,
            watchedSeconds: 100,
            completed: true,
            rating: 5,
        }]);
    };

    const app = express();
    app.use("/api/recommendations", recommendationRoutes);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");

    t.after(async () => {
        await new Promise((resolve) => server.close(resolve));
        Title.find = originalTitleFind;
        Interaction.find = originalInteractionFind;
        if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = originalJwtSecret;
    });

    const request = async ({ userId = requesterId, query = "" } = {}) => {
        const token = userId
            ? jwt.sign({ id: String(userId) }, TEST_SECRET)
            : null;
        const response = await fetch(
            `http://127.0.0.1:${server.address().port}/api/recommendations${query}`,
            {
                headers: token
                    ? { Authorization: `Bearer ${token}` }
                    : {},
            }
        );
        return { status: response.status, body: await response.json() };
    };

    return { request, interactionQueries };
};

test("authenticated recommendations use JWT identity and return only safe Title data", async (t) => {
    const harness = await createHarness(t);
    const response = await harness.request({
        query: `?userId=${otherUserId}`,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.recommendations.length, 1);
    assert.deepEqual(response.body.recommendations[0], {
        titleId: String(candidateTitleId).toLowerCase(),
        name: "Recommended Drama",
        genres: ["Drama"],
        score: 1,
        explanation: "Matches genres in your viewing history: Drama.",
    });
    assert.doesNotMatch(
        JSON.stringify(response.body),
        /userId|private-provider|private-key|videoAsset/
    );
    assert.equal(harness.interactionQueries[0].userId, requesterId.toString());
});

test("limit defaults to 10, accepts 1–20, and rejects malformed or out-of-range values", async (t) => {
    const harness = await createHarness(t, { candidateCount: 12 });

    const defaultLimitResponse = await harness.request();
    assert.equal(defaultLimitResponse.status, 200);
    assert.equal(defaultLimitResponse.body.recommendations.length, 10);
    const minimumLimitResponse = await harness.request({ query: "?limit=1" });
    assert.equal(minimumLimitResponse.status, 200);
    assert.equal(minimumLimitResponse.body.recommendations.length, 1);
    const maximumLimitResponse = await harness.request({ query: "?limit=20" });
    assert.equal(maximumLimitResponse.status, 200);
    assert.equal(maximumLimitResponse.body.recommendations.length, 12);
    for (const query of [
        "?limit=0",
        "?limit=21",
        "?limit=1.5",
        "?limit=nope",
        "?limit=1&limit=2",
    ]) {
        const response = await harness.request({ query });
        assert.equal(response.status, 400);
        assert.equal(response.body.success, false);
    }
});

test("recommendation endpoint requires authentication", async (t) => {
    const harness = await createHarness(t);

    const response = await harness.request({ userId: null });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
});
