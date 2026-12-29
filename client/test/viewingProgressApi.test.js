import assert from "node:assert/strict";
import { test } from "node:test";
import { createViewingProgressApi } from "../src/services/viewingProgressApi.js";

const response = (body, ok = true) => ({
    ok,
    json: async () => body,
});

test("progress API reads and saves only the authorized Watch Space progress", async () => {
    const requests = [];
    const api = createViewingProgressApi(
        async (url, options) => {
            requests.push({ url, options });
            return requests.length === 1
                ? response({
                    success: true,
                    progress: { titleId: "server-title", watchedSeconds: 30 },
                })
                : response({
                    success: true,
                    interaction: { watchedSeconds: 42, completed: true },
                });
        },
        { getItem: () => "test-token" }
    );

    const progress = await api.get("space/one");
    const saved = await api.save("space/one", {
        watchedSeconds: 42,
        completed: true,
    });

    assert.deepEqual(progress, {
        titleId: "server-title",
        watchedSeconds: 30,
    });
    assert.deepEqual(saved, { watchedSeconds: 42, completed: true });
    assert.equal(
        requests[0].url,
        "http://localhost:5000/api/watch-spaces/space%2Fone/viewing-progress"
    );
    assert.equal(requests[0].options.method, undefined);
    assert.equal(requests[1].options.method, "POST");
    assert.deepEqual(JSON.parse(requests[1].options.body), {
        watchedSeconds: 42,
        completed: true,
    });
    assert.equal(requests[1].options.headers.Authorization, "Bearer test-token");
});

test("progress API omits false completion and reports missing token or server errors", async () => {
    let requestBody;
    const api = createViewingProgressApi(
        async (_url, options) => {
            requestBody = options.body;
            return response({
                success: true,
                interaction: { watchedSeconds: 9 },
            });
        },
        { getItem: () => "test-token" }
    );

    await api.save("space-1", { watchedSeconds: 9, completed: false });
    assert.deepEqual(JSON.parse(requestBody), { watchedSeconds: 9 });

    const missingTokenApi = createViewingProgressApi(
        async () => response({ success: true }),
        { getItem: () => null }
    );
    await assert.rejects(missingTokenApi.get("space-1"), /session has expired/i);

    const failingApi = createViewingProgressApi(
        async () =>
            response(
                { success: false, message: "No published Title reference." },
                false
            ),
        { getItem: () => "test-token" }
    );
    await assert.rejects(
        failingApi.get("space-1"),
        { message: "No published Title reference." }
    );
});
