const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const TimelineEvent = require("../src/models/TimelineEvent");
const User = require("../src/models/User");
const WatchSpace = require("../src/models/WatchSpace");
const watchSpaceRoutes = require("../src/routes/watchSpaceRoutes");

const TEST_SECRET = "timeline-event-tests-only";
process.env.JWT_SECRET = TEST_SECRET;

const hostUserId = new mongoose.Types.ObjectId().toString();
const memberUserId = new mongoose.Types.ObjectId().toString();
const viewerUserId = new mongoose.Types.ObjectId().toString();
const outsiderUserId = new mongoose.Types.ObjectId().toString();
const adminUserId = new mongoose.Types.ObjectId().toString();
const watchSpaceId = new mongoose.Types.ObjectId().toString();
const otherWatchSpaceId = new mongoose.Types.ObjectId().toString();
const viewerOwnedWatchSpaceId = new mongoose.Types.ObjectId().toString();

const createHarness = async (t) => {
    const originalUserFindById = User.findById;
    const originalWatchSpaceFindById = WatchSpace.findById;
    const originalTimelineEventCreate = TimelineEvent.create;
    const originalTimelineEventFind = TimelineEvent.find;
    const users = new Map([
        [hostUserId, { role: "host" }],
        [memberUserId, { role: "viewer" }],
        [viewerUserId, { role: "viewer" }],
        [adminUserId, { role: "admin" }],
    ]);
    const watchSpaces = new Map([
        [watchSpaceId, {
            _id: watchSpaceId,
            hostUserId,
            participantIds: [hostUserId, memberUserId],
        }],
        [otherWatchSpaceId, {
            _id: otherWatchSpaceId,
            hostUserId: memberUserId,
            participantIds: [memberUserId],
        }],
        [viewerOwnedWatchSpaceId, {
            _id: viewerOwnedWatchSpaceId,
            hostUserId: viewerUserId,
            participantIds: [viewerUserId],
        }],
    ]);
    const events = [];

    User.findById = (id) => ({
        select: async () => users.get(String(id)) || null,
    });
    WatchSpace.findById = async (id) => watchSpaces.get(String(id)) || null;
    TimelineEvent.create = async (fields) => {
        const event = {
            _id: new mongoose.Types.ObjectId(),
            createdAt: new Date(),
            ...fields,
        };
        events.push(event);
        return event;
    };
    TimelineEvent.find = (filter) => {
        let sortOptions;
        return {
            sort(options) {
                sortOptions = options;
                return this;
            },
            async lean() {
                const matches = events.filter(
                    (event) =>
                        String(event.watchSpaceId) === String(filter.watchSpaceId)
                );
                return matches.sort((left, right) => {
                    const timestampDifference =
                        left.timestampSeconds - right.timestampSeconds;
                    if (timestampDifference !== 0) return timestampDifference;
                    if (sortOptions?._id) {
                        return String(left._id).localeCompare(String(right._id));
                    }
                    return 0;
                });
            },
        };
    };

    const app = express();
    app.use(express.json());
    app.use("/api/watch-spaces", watchSpaceRoutes);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(async () => {
        await new Promise((resolve) => server.close(resolve));
        User.findById = originalUserFindById;
        WatchSpace.findById = originalWatchSpaceFindById;
        TimelineEvent.create = originalTimelineEventCreate;
        TimelineEvent.find = originalTimelineEventFind;
    });

    const request = async (userId, path, options = {}) => {
        const token = userId ? jwt.sign({ id: userId }, TEST_SECRET) : null;
        const response = await fetch(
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
        return {
            status: response.status,
            body: await response.json(),
        };
    };

    return { events, request };
};

const timelinePath = `/api/watch-spaces/${watchSpaceId}/timeline-events`;

test("Watch Space host can create a valid timeline event", async (t) => {
    const harness = await createHarness(t);
    const response = await harness.request(hostUserId, timelinePath, {
        method: "POST",
        body: JSON.stringify({
            timestampSeconds: 42.5,
            title: "A key moment",
            description: "The characters discover a clue.",
            category: "plot",
        }),
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.success, true);
    assert.equal(response.body.timelineEvent.watchSpaceId, watchSpaceId);
    assert.equal(response.body.timelineEvent.timestampSeconds, 42.5);
    assert.equal(harness.events.length, 1);
});

test("viewer-role Watch Space owner can upload to their own space", async (t) => {
    const harness = await createHarness(t);
    const response = await harness.request(
        viewerUserId,
        `/api/watch-spaces/${viewerOwnedWatchSpaceId}/timeline-events`,
        {
            method: "POST",
            body: JSON.stringify({
                timestampSeconds: 24,
                title: "Owner upload",
                description: "The owner has the viewer account role.",
                category: "plot",
            }),
        }
    );

    assert.equal(response.status, 201);
    assert.equal(response.body.timelineEvent.watchSpaceId, viewerOwnedWatchSpaceId);
});

test("admins can create events, but host-role users can only upload to their own space", async (t) => {
    const harness = await createHarness(t);

    const deniedHostResponse = await harness.request(hostUserId,
        `/api/watch-spaces/${otherWatchSpaceId}/timeline-events`, {
            method: "POST",
            body: JSON.stringify({
                timestampSeconds: 10,
                title: "Unauthorized",
                description: "Wrong space.",
                category: "plot",
            }),
        });
    assert.equal(deniedHostResponse.status, 403);

    const adminResponse = await harness.request(adminUserId,
        `/api/watch-spaces/${otherWatchSpaceId}/timeline-events`, {
            method: "POST",
            body: JSON.stringify({
                timestampSeconds: 10,
                title: "Admin event",
                description: "Added by an admin.",
                category: "plot",
            }),
        });
    assert.equal(adminResponse.status, 201);
});

test("timeline event creation rejects missing fields and invalid timestamps", async (t) => {
    const harness = await createHarness(t);
    const invalidEvents = [
        {
            timestampSeconds: 10,
            description: "Missing a title.",
            category: "plot",
        },
        {
            timestampSeconds: -1,
            title: "Invalid time",
            description: "Timestamp is negative.",
            category: "plot",
        },
        {
            timestampSeconds: "12",
            title: "Wrong type",
            description: "Timestamp must be numeric.",
            category: "plot",
        },
    ];

    for (const event of invalidEvents) {
        const response = await harness.request(hostUserId, timelinePath, {
            method: "POST",
            body: JSON.stringify(event),
        });
        assert.equal(response.status, 400);
        assert.equal(response.body.success, false);
    }
    assert.equal(harness.events.length, 0);
});

test("viewers cannot upload timeline events", async (t) => {
    const harness = await createHarness(t);
    const response = await harness.request(viewerUserId, timelinePath, {
        method: "POST",
        body: JSON.stringify({
            timestampSeconds: 5,
            title: "Viewer upload",
            description: "Should be rejected.",
            category: "plot",
        }),
    });

    assert.equal(response.status, 403);
    assert.equal(harness.events.length, 0);
});

test("unauthenticated users cannot upload timeline events", async (t) => {
    const harness = await createHarness(t);
    const response = await harness.request(null, timelinePath, {
        method: "POST",
        body: JSON.stringify({
            timestampSeconds: 5,
            title: "Unauthenticated upload",
            description: "Should require a JWT.",
            category: "plot",
        }),
    });

    assert.equal(response.status, 401);
    assert.equal(harness.events.length, 0);
});

test("Watch Space members retrieve timeline events in timestamp order", async (t) => {
    const harness = await createHarness(t);
    for (const timestampSeconds of [90, 12.5, 42]) {
        await harness.request(hostUserId, timelinePath, {
            method: "POST",
            body: JSON.stringify({
                timestampSeconds,
                title: `Event at ${timestampSeconds}`,
                description: "An event.",
                category: "plot",
            }),
        });
    }

    const response = await harness.request(
        memberUserId,
        timelinePath,
        { method: "GET" }
    );

    assert.equal(response.status, 200);
    assert.deepEqual(
        response.body.timelineEvents.map((event) => event.timestampSeconds),
        [12.5, 42, 90]
    );
});

test("non-members cannot retrieve another Watch Space's timeline events", async (t) => {
    const harness = await createHarness(t);
    const response = await harness.request(outsiderUserId, timelinePath, {
        method: "GET",
    });

    assert.equal(response.status, 403);
});
