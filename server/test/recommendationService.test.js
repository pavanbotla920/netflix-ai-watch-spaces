const assert = require("node:assert/strict");
const { test } = require("node:test");
const mongoose = require("mongoose");
const Interaction = require("../src/models/Interaction");
const Title = require("../src/models/Title");
const {
    getRecommendations,
    RecommendationServiceError,
} = require("../src/services/recommendationService");

const objectId = (suffix) =>
    new mongoose.Types.ObjectId(suffix.padStart(24, "0"));

const requesterId = objectId("101");
const neighborId = objectId("201");
const lowOverlapId = objectId("202");
const titleIds = {
    drama: objectId("1"),
    comedy: objectId("2"),
    dramaCandidate: objectId("3"),
    sciFiCandidate: objectId("4"),
    unpublished: objectId("5"),
};

const titles = [
    { _id: titleIds.drama, name: "Drama One", genres: ["Drama"], durationSeconds: 100, isPublished: true },
    { _id: titleIds.comedy, name: "Comedy One", genres: ["Comedy"], durationSeconds: 100, isPublished: true },
    { _id: titleIds.dramaCandidate, name: "Drama Pick", genres: ["Drama"], durationSeconds: 100, isPublished: true },
    { _id: titleIds.sciFiCandidate, name: "Science Pick", genres: ["Science Fiction"], durationSeconds: 100, isPublished: true },
    { _id: titleIds.unpublished, name: "Hidden Title", genres: ["Drama"], durationSeconds: 100, isPublished: false },
];

const interaction = (userId, titleId) => ({
    userId,
    titleId,
    watchedSeconds: 100,
    completed: true,
    rating: 5,
    coWatchUserIds: [objectId("909")],
    lastWatchedAt: new Date("2026-01-01T00:00:00.000Z"),
});

const makeQuery = (results, onSelect) => ({
    select(fields) {
        onSelect?.(fields);
        return this;
    },
    lean: async () => results,
});

const createHarness = (
    t,
    { history = true, availableTitles = titles } = {}
) => {
    const originalTitleFind = Title.find;
    const originalInteractionFind = Interaction.find;
    const requesterInteractions = history
        ? [
            interaction(requesterId, titleIds.drama),
            interaction(requesterId, titleIds.comedy),
        ]
        : [];
    const neighborInteractions = [
        interaction(neighborId, titleIds.drama),
        interaction(neighborId, titleIds.comedy),
        interaction(neighborId, titleIds.dramaCandidate),
        interaction(neighborId, titleIds.sciFiCandidate),
        interaction(lowOverlapId, titleIds.drama),
        interaction(lowOverlapId, titleIds.sciFiCandidate),
    ];
    const interactionFilters = [];
    const selectedFields = [];

    Title.find = (filter) => {
        assert.deepEqual(filter, { isPublished: true });
        return makeQuery(
            availableTitles.filter((title) => title.isPublished),
            (fields) => selectedFields.push({ model: "Title", fields })
        );
    };

    Interaction.find = (filter) => {
        interactionFilters.push(filter);
        return makeQuery(
            (() => {
                if (filter.userId && !filter.userId.$in && !filter.userId.$ne) {
                    assert.equal(String(filter.userId), String(requesterId));
                    return requesterInteractions.filter((entry) =>
                        filter.titleId.$in.some(
                            (id) => String(id) === String(entry.titleId)
                        )
                    );
                }

                if (filter.userId?.$ne) {
                    const targetTitleIds = new Set(
                        filter.titleId.$in.map(String)
                    );
                    return neighborInteractions.filter(
                        (entry) =>
                            String(entry.userId) !== String(filter.userId.$ne) &&
                            targetTitleIds.has(String(entry.titleId))
                    );
                }

                const userIds = new Set(filter.userId.$in.map(String));
                const publishedIds = new Set(filter.titleId.$in.map(String));
                return neighborInteractions.filter(
                    (entry) =>
                        userIds.has(String(entry.userId)) &&
                        publishedIds.has(String(entry.titleId))
                );
            })(),
            (fields) => selectedFields.push({ model: "Interaction", fields })
        );
    };

    t.after(() => {
        Title.find = originalTitleFind;
        Interaction.find = originalInteractionFind;
    });

    return { interactionFilters, selectedFields };
};

test("loads published Title data and only necessary interactions for scoring", async (t) => {
    const harness = createHarness(t);

    const recommendations = await getRecommendations({ userId: requesterId });

    assert.deepEqual(
        recommendations.map(({ name }) => name),
        ["Drama Pick", "Science Pick"]
    );
    assert.equal(recommendations[0].score, 1);
    assert.equal(recommendations[1].score, 1);
    assert.match(recommendations[1].explanation, /similar interaction patterns/);
    assert.deepEqual(harness.interactionFilters[0], {
        userId: requesterId,
        titleId: { $in: titles.filter((title) => title.isPublished).map((title) => title._id) },
    });
    assert.deepEqual(harness.interactionFilters[2].userId.$in, [
        String(neighborId),
    ]);
    assert.ok(
        harness.selectedFields
            .filter(({ model }) => model === "Interaction")
            .every(({ fields }) =>
            fields.includes("userId titleId watchedSeconds completed rating")
            )
    );
    assert.doesNotMatch(JSON.stringify(recommendations), /coWatchUserIds|lastWatchedAt|909|201/);
    assert.equal(recommendations.some((item) => item.name === "Hidden Title"), false);
});

test("users without history get an empty list without loading other users", async (t) => {
    const noHistoryHarness = createHarness(t, { history: false });

    assert.deepEqual(
        await getRecommendations({ userId: requesterId }),
        []
    );
    assert.equal(noHistoryHarness.interactionFilters.length, 1);
});

test("users with no unseen published candidates get an empty list", async (t) => {
    const emptyCandidateHarness = createHarness(t, {
        availableTitles: [titles[0]],
    });

    assert.deepEqual(
        await getRecommendations({ userId: requesterId }),
        []
    );
    assert.equal(emptyCandidateHarness.interactionFilters.length, 1);
});

test("service validates authenticated identity and the 1–20 limit", async () => {
    await assert.rejects(
        getRecommendations({ userId: "not-an-object-id" }),
        (error) =>
            error instanceof RecommendationServiceError &&
            error.statusCode === 401
    );
    await assert.rejects(
        getRecommendations({ userId: requesterId, limit: 21 }),
        (error) =>
            error instanceof RecommendationServiceError &&
            error.statusCode === 400
    );
});
