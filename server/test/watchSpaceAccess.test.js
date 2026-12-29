const assert = require("node:assert/strict");
const { test } = require("node:test");
const mongoose = require("mongoose");
const WatchSpace = require("../src/models/WatchSpace");
const {
    createWatchSpace,
    getWatchSpaces,
} = require("../src/controllers/watchSpaceController");

const userId = new mongoose.Types.ObjectId().toString();
const titleId = new mongoose.Types.ObjectId();

const createValidWatchSpace = (fields = {}) =>
    new WatchSpace({
        roomName: "Test room",
        titleId: "legacy-title-id",
        hostUserId: new mongoose.Types.ObjectId(),
        inviteCode: "ABC234",
        ...fields,
    });

const createResponse = () => ({
    statusCode: null,
    body: null,
    status(statusCode) {
        this.statusCode = statusCode;
        return this;
    },
    json(body) {
        this.body = body;
        return this;
    },
});

test("legacy Watch Space with only titleId remains valid and has no titleRef", async () => {
    const watchSpace = createValidWatchSpace();

    await watchSpace.validate();

    assert.equal(watchSpace.titleId, "legacy-title-id");
    assert.equal(watchSpace.titleRef, undefined);
});

test("Watch Space can retain titleId and reference a Title", async () => {
    const watchSpace = createValidWatchSpace({ titleRef: titleId });

    await watchSpace.validate();

    assert.equal(watchSpace.titleId, "legacy-title-id");
    assert.equal(String(watchSpace.titleRef), String(titleId));
});

test("Watch Space titleRef is optional", async () => {
    const watchSpace = createValidWatchSpace({ titleRef: undefined });

    await watchSpace.validate();

    assert.equal(watchSpace.titleRef, undefined);
});

test("Watch Space rejects an invalid titleRef ObjectId", async () => {
    const watchSpace = createValidWatchSpace({ titleRef: "not-an-object-id" });

    await assert.rejects(watchSpace.validate(), (error) =>
        Boolean(error.errors.titleRef)
    );
});

test("creating a Watch Space records the creator as owner and member", async (t) => {
    const originalCreate = WatchSpace.create;
    let createdRecord;
    WatchSpace.create = async (record) => {
        createdRecord = record;
        return {
            _id: new mongoose.Types.ObjectId(),
            ...record,
            status: "scheduled",
            playback: { state: "paused", positionSeconds: 0 },
            createdAt: new Date(),
        };
    };
    t.after(() => {
        WatchSpace.create = originalCreate;
    });

    const response = createResponse();
    await createWatchSpace(
        {
            user: { id: userId },
            body: { roomName: "Owner's room", titleId: "test-title" },
        },
        response
    );

    assert.equal(response.statusCode, 201);
    assert.equal(String(createdRecord.hostUserId), userId);
    assert.deepEqual(createdRecord.participantIds.map(String), [userId]);
});

test("Watch Space listing is scoped to the authenticated owner and members", async (t) => {
    const originalFind = WatchSpace.find;
    let query;
    WatchSpace.find = (filter) => {
        query = filter;
        return {
            populate() {
                return this;
            },
            select() {
                return this;
            },
            sort: async () => [],
        };
    };
    t.after(() => {
        WatchSpace.find = originalFind;
    });

    const response = createResponse();
    await getWatchSpaces({ user: { id: userId } }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(query, {
        status: { $in: ["scheduled", "live"] },
        $or: [
            { hostUserId: userId },
            { participantIds: userId },
        ],
    });
});
