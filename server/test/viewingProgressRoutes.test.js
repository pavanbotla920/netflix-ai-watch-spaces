const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Interaction = require("../src/models/Interaction");
const Title = require("../src/models/Title");
const WatchSpace = require("../src/models/WatchSpace");
const watchSpaceRoutes = require("../src/routes/watchSpaceRoutes");
const { recordViewingProgress } = require("../src/services/viewingProgressService");

const TEST_SECRET = "viewing-progress-route-tests-only";

const hostUserId = new mongoose.Types.ObjectId().toString();
const memberUserId = new mongoose.Types.ObjectId().toString();
const outsiderUserId = new mongoose.Types.ObjectId().toString();
const watchSpaceId = new mongoose.Types.ObjectId().toString();
const legacyWatchSpaceId = new mongoose.Types.ObjectId().toString();
const invalidTitleRefWatchSpaceId = new mongoose.Types.ObjectId().toString();
const missingTitleWatchSpaceId = new mongoose.Types.ObjectId().toString();
const unpublishedWatchSpaceId = new mongoose.Types.ObjectId().toString();
const titleId = new mongoose.Types.ObjectId().toString();
const unpublishedTitleId = new mongoose.Types.ObjectId().toString();

const createHarness = async (t) => {
    const originalJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = TEST_SECRET;
    const originalWatchSpaceFindById = WatchSpace.findById;
    const originalTitleFindById = Title.findById;
    const originalInteractionFindOne = Interaction.findOne;
    const originalInteractionFindOneAndUpdate = Interaction.findOneAndUpdate;
    const watchSpaces = new Map([
        [watchSpaceId, {
            _id: watchSpaceId,
            hostUserId,
            participantIds: [hostUserId, memberUserId],
            titleRef: titleId,
        }],
        [legacyWatchSpaceId, {
            _id: legacyWatchSpaceId,
            hostUserId,
            participantIds: [hostUserId, memberUserId],
        }],
        [invalidTitleRefWatchSpaceId, {
            _id: invalidTitleRefWatchSpaceId,
            hostUserId,
            participantIds: [memberUserId],
            titleRef: "not-an-object-id",
        }],
        [missingTitleWatchSpaceId, {
            _id: missingTitleWatchSpaceId,
            hostUserId,
            participantIds: [memberUserId],
            titleRef: new mongoose.Types.ObjectId().toString(),
        }],
        [unpublishedWatchSpaceId, {
            _id: unpublishedWatchSpaceId,
            hostUserId,
            participantIds: [memberUserId],
            titleRef: unpublishedTitleId,
        }],
    ]);
    const titles = new Map([
        [titleId, { _id: titleId, isPublished: true, durationSeconds: 120 }],
        [unpublishedTitleId, {
            _id: unpublishedTitleId,
            isPublished: false,
            durationSeconds: 120,
        }],
    ]);
    const interactions = new Map();
    const upsertCalls = [];

    WatchSpace.findById = async (id) => watchSpaces.get(String(id)) || null;
    Title.findById = (id) => ({
        select() {
            return this;
        },
        lean: async () => titles.get(String(id)) || null,
    });
    Interaction.findOne = (filter) => ({
        select() {
            return this;
        },
        lean: async () =>
            interactions.get(`${filter.userId}:${filter.titleId}`) || null,
    });
    Interaction.findOneAndUpdate = async (filter, update, options) => {
        upsertCalls.push({ filter, update, options });
        const key = `${filter.userId}:${filter.titleId}`;
        const existingInteraction = interactions.get(key);
        const interaction = existingInteraction || {
            userId: filter.userId,
            titleId: filter.titleId,
            watchedSeconds: 0,
            completed: false,
            coWatchUserIds: [],
        };
        interaction.watchedSeconds = Math.max(
            interaction.watchedSeconds,
            update.$max.watchedSeconds
        );
        Object.assign(interaction, update.$set);
        interactions.set(key, interaction);
        return interaction;
    };

    const app = express();
    app.use(express.json());
    app.use("/api/watch-spaces", watchSpaceRoutes);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");

    t.after(async () => {
        await new Promise((resolve) => server.close(resolve));
        WatchSpace.findById = originalWatchSpaceFindById;
        Title.findById = originalTitleFindById;
        Interaction.findOne = originalInteractionFindOne;
        Interaction.findOneAndUpdate = originalInteractionFindOneAndUpdate;
        if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = originalJwtSecret;
    });

    const request = async (userId, id, body) => {
        const token = userId ? jwt.sign({ id: userId }, TEST_SECRET) : null;
        const response = await fetch(
            `http://127.0.0.1:${server.address().port}/api/watch-spaces/${id}/viewing-progress`,
            {
                method: body === undefined ? "GET" : "POST",
                headers: {
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    ...(body !== undefined
                        ? { "Content-Type": "application/json" }
                        : {}),
                },
                ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
            }
        );
        return { status: response.status, body: await response.json() };
    };

    return { request, interactions, upsertCalls, watchSpaces };
};

test("authenticated member records progress using JWT and Watch Space titleRef", async (t) => {
    const harness = await createHarness(t);
    const response = await harness.request(memberUserId, watchSpaceId, {
        watchedSeconds: 50,
        completed: true,
        rating: 4,
        userId: outsiderUserId,
        titleId: new mongoose.Types.ObjectId().toString(),
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.interaction.titleId, titleId);
    assert.equal(response.body.interaction.watchedSeconds, 50);
    assert.equal(response.body.interaction.completed, true);
    assert.equal(response.body.interaction.rating, 4);
    assert.equal("userId" in response.body.interaction, false);
    assert.deepEqual(harness.upsertCalls[0].filter, {
        userId: memberUserId,
        titleId,
    });
    assert.deepEqual(harness.upsertCalls[0].options, {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
    });
    assert.equal(harness.upsertCalls.length, 1);
});

test("upsert leaves existing completion and rating untouched when omitted", async (t) => {
    const harness = await createHarness(t);

    await harness.request(memberUserId, watchSpaceId, {
        watchedSeconds: 50,
        completed: true,
        rating: 5,
    });
    const response = await harness.request(memberUserId, watchSpaceId, {
        watchedSeconds: 80,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.interaction.watchedSeconds, 80);
    assert.equal(response.body.interaction.completed, true);
    assert.equal(response.body.interaction.rating, 5);
    assert.equal("completed" in harness.upsertCalls[1].update.$set, false);
    assert.equal("rating" in harness.upsertCalls[1].update.$set, false);
    assert.equal(harness.upsertCalls.length, 2);
});

test("progress snapshots support rewatches and stale snapshots cannot reduce totals", async (t) => {
    const harness = await createHarness(t);

    const rewatch = await harness.request(memberUserId, watchSpaceId, {
        watchedSeconds: 150,
        completed: true,
    });
    const stale = await harness.request(memberUserId, watchSpaceId, {
        watchedSeconds: 80,
        completed: false,
    });

    assert.equal(rewatch.status, 200);
    assert.equal(rewatch.body.interaction.watchedSeconds, 150);
    assert.equal(stale.status, 200);
    assert.equal(stale.body.interaction.watchedSeconds, 150);
    assert.equal(stale.body.interaction.completed, true);
    assert.deepEqual(harness.upsertCalls[1].update.$max, {
        watchedSeconds: 80,
    });
    assert.equal("completed" in harness.upsertCalls[1].update.$set, false);
});

test("member can load their own saved baseline; new Interaction starts at zero", async (t) => {
    const harness = await createHarness(t);
    harness.interactions.set(`${memberUserId}:${titleId}`, {
        watchedSeconds: 45,
        completed: false,
    });

    const existing = await harness.request(memberUserId, watchSpaceId);
    const missing = await harness.request(hostUserId, watchSpaceId);
    const outsider = await harness.request(outsiderUserId, watchSpaceId);
    const unauthenticated = await harness.request(null, watchSpaceId);

    assert.equal(existing.status, 200);
    assert.deepEqual(existing.body.progress, {
        titleId,
        durationSeconds: 120,
        watchedSeconds: 45,
        completed: false,
    });
    assert.equal(missing.status, 200);
    assert.deepEqual(missing.body.progress, {
        titleId,
        durationSeconds: 120,
        watchedSeconds: 0,
        completed: false,
    });
    assert.equal(outsider.status, 403);
    assert.equal(unauthenticated.status, 401);
});

test("participants in one Watch Space write separate user Interactions", async (t) => {
    const harness = await createHarness(t);

    await harness.request(memberUserId, watchSpaceId, { watchedSeconds: 30 });
    await harness.request(hostUserId, watchSpaceId, { watchedSeconds: 12 });

    assert.equal(
        harness.interactions.get(`${memberUserId}:${titleId}`).watchedSeconds,
        30
    );
    assert.equal(
        harness.interactions.get(`${hostUserId}:${titleId}`).watchedSeconds,
        12
    );
});

test("Watch Space owner can record progress and non-members are denied", async (t) => {
    const harness = await createHarness(t);

    const ownerResponse = await harness.request(hostUserId, watchSpaceId, {
        watchedSeconds: 10,
    });
    const outsiderResponse = await harness.request(outsiderUserId, watchSpaceId, {
        watchedSeconds: 10,
    });
    const unauthenticatedResponse = await harness.request(null, watchSpaceId, {
        watchedSeconds: 10,
    });

    assert.equal(ownerResponse.status, 200);
    assert.equal(outsiderResponse.status, 403);
    assert.equal(unauthenticatedResponse.status, 401);
    assert.equal(harness.upsertCalls.length, 1);
});

test("viewing progress rejects invalid values", async (t) => {
    const harness = await createHarness(t);

    for (const body of [
        {},
        { watchedSeconds: "10" },
        { watchedSeconds: -1 },
        { watchedSeconds: null },
        { watchedSeconds: 10, completed: "yes" },
        { watchedSeconds: 10, rating: 0 },
        { watchedSeconds: 10, rating: 6 },
        { watchedSeconds: 10, rating: 2.5 },
    ]) {
        const response = await harness.request(memberUserId, watchSpaceId, body);
        assert.equal(response.status, 400);
        assert.equal(response.body.success, false);
    }

    await assert.rejects(
        recordViewingProgress({
            watchSpace: harness.watchSpaces.get(watchSpaceId),
            userId: memberUserId,
            progress: { watchedSeconds: Number.POSITIVE_INFINITY },
        }),
        { statusCode: 400 }
    );
    assert.equal(harness.upsertCalls.length, 0);
});

test("legacy, invalid, missing, and unpublished Title references cannot be recorded", async (t) => {
    const harness = await createHarness(t);

    for (const id of [
        legacyWatchSpaceId,
        invalidTitleRefWatchSpaceId,
        missingTitleWatchSpaceId,
        unpublishedWatchSpaceId,
    ]) {
        const response = await harness.request(memberUserId, id, {
            watchedSeconds: 10,
        });
        const baseline = await harness.request(memberUserId, id);
        assert.equal(response.status, 422);
        assert.equal(response.body.success, false);
        assert.equal(baseline.status, 422);
        assert.equal(baseline.body.success, false);
    }

    assert.equal(harness.upsertCalls.length, 0);
});
