import assert from "node:assert/strict";
import { test } from "node:test";
import { createTimelineEventApi } from "../src/services/timelineEventApi.js";

const successfulResponse = (body) => ({
    ok: true,
    json: async () => body,
});

test("timeline event creation posts the authenticated event to its Watch Space", async () => {
    let request;
    const api = createTimelineEventApi(
        async (url, options) => {
            request = { url, options };
            return successfulResponse({
                success: true,
                timelineEvent: { _id: "event-1", timestampSeconds: 142 },
            });
        },
        { getItem: (key) => key === "token" ? "test-token" : null }
    );
    const event = {
        timestampSeconds: 142,
        title: "The reveal",
        description: "A hidden detail is revealed.",
        category: "Plot point",
    };

    const result = await api.createTimelineEvent("space/one", event);

    assert.equal(
        request.url,
        "http://localhost:5000/api/watch-spaces/space%2Fone/timeline-events"
    );
    assert.equal(request.options.method, "POST");
    assert.equal(request.options.headers["Content-Type"], "application/json");
    assert.equal(request.options.headers.Authorization, "Bearer test-token");
    assert.deepEqual(JSON.parse(request.options.body), event);
    assert.deepEqual(result, { _id: "event-1", timestampSeconds: 142 });
});

test("timeline event creation reports missing sessions and backend validation errors", async () => {
    let fetchCalled = false;
    const missingTokenApi = createTimelineEventApi(
        async () => {
            fetchCalled = true;
            return successfulResponse({ success: true });
        },
        { getItem: () => null }
    );

    await assert.rejects(
        missingTokenApi.createTimelineEvent("space-1", {}),
        { message: "Your session has expired. Sign in again to add a timeline event." }
    );
    assert.equal(fetchCalled, false);

    const failingApi = createTimelineEventApi(
        async () => ({
            ok: false,
            json: async () => ({
                success: false,
                message: "Timestamp must be a finite, non-negative number.",
            }),
        }),
        { getItem: () => "test-token" }
    );
    await assert.rejects(
        failingApi.createTimelineEvent("space-1", {}),
        { message: "Timestamp must be a finite, non-negative number." }
    );
});
