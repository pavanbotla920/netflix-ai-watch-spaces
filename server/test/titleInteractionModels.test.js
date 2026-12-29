const assert = require("node:assert/strict");
const { test } = require("node:test");
const mongoose = require("mongoose");
const Interaction = require("../src/models/Interaction");
const Title = require("../src/models/Title");

const userId = new mongoose.Types.ObjectId();
const otherUserId = new mongoose.Types.ObjectId();
const titleId = new mongoose.Types.ObjectId();

const validationErrors = async (document) => {
    try {
        await document.validate();
        return null;
    } catch (error) {
        return error.errors;
    }
};

test("Title defaults new records to unpublished", async () => {
    const title = new Title({ name: "Unpublished title", durationSeconds: 1 });

    await title.validate();

    assert.equal(title.isPublished, false);
});

test("Title accepts explicit published and unpublished values", async () => {
    const published = new Title({
        name: "Published title",
        durationSeconds: 1,
        isPublished: true,
    });
    const unpublished = new Title({
        name: "Unpublished title",
        durationSeconds: 1,
        isPublished: false,
    });

    await published.validate();
    await unpublished.validate();

    assert.equal(published.isPublished, true);
    assert.equal(unpublished.isPublished, false);
});

test("existing Title documents without isPublished default to unpublished", async () => {
    const existingTitle = Title.hydrate({
        _id: new mongoose.Types.ObjectId(),
        name: "Existing title",
        durationSeconds: 1,
    });

    await existingTitle.validate();

    assert.equal(existingTitle.isPublished, false);
});

test("Title applies defaults and trims its validated content", async () => {
    const title = new Title({
        name: "  Example title  ",
        genres: ["  Drama ", "Science Fiction  "],
        durationSeconds: 1200,
        videoAsset: {
            provider: "  local-storage ",
            assetKey: "  films/example.mp4 ",
            contentType: "video/mp4",
        },
    });

    await title.validate();

    assert.equal(title.name, "Example title");
    assert.deepEqual(title.genres, ["Drama", "Science Fiction"]);
    assert.equal(title.videoAsset.provider, "local-storage");
    assert.equal(title.videoAsset.assetKey, "films/example.mp4");
    assert.equal(Title.schema.options.timestamps, true);

    const withoutAsset = new Title({
        name: "No asset yet",
        durationSeconds: 1,
    });
    await withoutAsset.validate();
    assert.deepEqual(withoutAsset.genres, []);
    assert.equal(withoutAsset.videoAsset, undefined);

    const assetWithoutOptionalContentType = new Title({
        name: "Asset without content type",
        durationSeconds: 1,
        videoAsset: {
            provider: "storage",
            assetKey: "films/example.mp4",
        },
    });
    await assetWithoutOptionalContentType.validate();
    assert.equal(assetWithoutOptionalContentType.videoAsset.contentType, undefined);
});

test("Title rejects invalid names, genres, and non-positive or non-finite durations", async () => {
    const invalidTitles = [
        new Title({ name: "  ", durationSeconds: 1 }),
        new Title({ name: "x".repeat(201), durationSeconds: 1 }),
        new Title({ name: "Empty genre", genres: ["Drama", "  "], durationSeconds: 1 }),
        new Title({ name: "Duplicate genre", genres: ["Drama", " drama "], durationSeconds: 1 }),
        new Title({ name: "Zero duration", durationSeconds: 0 }),
        new Title({ name: "Infinite duration", durationSeconds: Infinity }),
    ];

    for (const title of invalidTitles) {
        assert.ok(await validationErrors(title));
    }
});

test("Title rejects URL-like asset keys and non-video content types", async () => {
    const signedUrl = new Title({
        name: "URL asset",
        durationSeconds: 1,
        videoAsset: {
            provider: "storage",
            assetKey: "https://example.invalid/video?signature=temporary",
        },
    });
    const invalidContentType = new Title({
        name: "Invalid MIME",
        durationSeconds: 1,
        videoAsset: {
            provider: "storage",
            assetKey: "video-1",
            contentType: "application/json",
        },
    });

    assert.ok(await validationErrors(signedUrl));
    assert.ok(await validationErrors(invalidContentType));
});

test("Title rejects missing, blank, and invalid video asset providers", async () => {
    const missingProvider = new Title({
        name: "Missing provider",
        durationSeconds: 1,
        videoAsset: { assetKey: "films/example.mp4" },
    });
    const blankProvider = new Title({
        name: "Blank provider",
        durationSeconds: 1,
        videoAsset: {
            provider: "   ",
            assetKey: "films/example.mp4",
        },
    });
    const oversizedProvider = new Title({
        name: "Invalid provider",
        durationSeconds: 1,
        videoAsset: {
            provider: "p".repeat(101),
            assetKey: "films/example.mp4",
        },
    });

    for (const title of [missingProvider, blankProvider, oversizedProvider]) {
        const errors = await validationErrors(title);
        assert.ok(errors);
        assert.ok(errors["videoAsset.provider"]);
    }
});

test("Title indexes genres without imposing unique names", () => {
    const indexes = Title.schema.indexes();

    assert.ok(indexes.some(([keys]) => keys.genres === 1));
    assert.equal(
        indexes.some(([keys, options]) => keys.name && options.unique),
        false
    );
});

test("Interaction applies defaults and accepts valid individual title data", async () => {
    const interaction = new Interaction({
        userId,
        titleId,
        watchedSeconds: 42.5,
        rating: 4,
        coWatchUserIds: [otherUserId],
    });

    await interaction.validate();

    assert.equal(interaction.completed, false);
    assert.equal(interaction.lastWatchedAt, null);
    assert.deepEqual(interaction.coWatchUserIds.map(String), [String(otherUserId)]);
    assert.equal(Interaction.schema.options.timestamps, true);

    const unrated = new Interaction({ userId, titleId });
    await unrated.validate();
    assert.equal(unrated.watchedSeconds, 0);
    assert.equal(unrated.rating, undefined);
    assert.deepEqual(unrated.coWatchUserIds, []);
});

test("Interaction rejects negative or non-finite watch time and invalid ratings", async () => {
    const invalidInteractions = [
        new Interaction({ userId, titleId, watchedSeconds: -1 }),
        new Interaction({ userId, titleId, watchedSeconds: Infinity }),
        new Interaction({ userId, titleId, rating: 0 }),
        new Interaction({ userId, titleId, rating: 6 }),
        new Interaction({ userId, titleId, rating: 3.5 }),
    ];

    for (const interaction of invalidInteractions) {
        assert.ok(await validationErrors(interaction));
    }
});

test("Interaction rejects invalid userId and titleId ObjectIds", async () => {
    const invalidUserId = new Interaction({
        userId: "not-an-object-id",
        titleId,
    });
    const invalidTitleId = new Interaction({
        userId,
        titleId: "not-an-object-id",
    });

    const userErrors = await validationErrors(invalidUserId);
    const titleErrors = await validationErrors(invalidTitleId);

    assert.ok(userErrors?.userId);
    assert.ok(titleErrors?.titleId);
});

test("Interaction rejects duplicate co-watch users and self-reference", async () => {
    const duplicateCoWatchers = new Interaction({
        userId,
        titleId,
        coWatchUserIds: [otherUserId, otherUserId],
    });
    const selfAsCoWatcher = new Interaction({
        userId,
        titleId,
        coWatchUserIds: [userId],
    });

    assert.ok(await validationErrors(duplicateCoWatchers));
    assert.ok(await validationErrors(selfAsCoWatcher));

    const invalidCoWatchUser = new Interaction({
        userId,
        titleId,
        coWatchUserIds: ["not-an-object-id"],
    });
    const coWatchErrors = await validationErrors(invalidCoWatchUser);

    assert.ok(coWatchErrors);
    assert.ok(
        Object.keys(coWatchErrors).some((path) =>
            path.startsWith("coWatchUserIds")
        )
    );
});

test("Interaction declares the required compound indexes", () => {
    const indexes = Interaction.schema.indexes();
    const hasIndex = (keys, unique = false) =>
        indexes.some(
            ([indexKeys, options]) =>
                JSON.stringify(indexKeys) === JSON.stringify(keys) &&
                Boolean(options.unique) === unique
        );

    assert.ok(hasIndex({ userId: 1, titleId: 1 }, true));
    assert.ok(hasIndex({ titleId: 1, rating: -1 }));
    assert.ok(hasIndex({ userId: 1, lastWatchedAt: -1 }));
});
