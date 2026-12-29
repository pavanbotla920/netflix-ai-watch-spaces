import assert from "node:assert/strict";
import { test } from "node:test";
import { createRecommendationApi } from "../src/services/recommendationApi.js";

const recommendation = {
    titleId: "title-1",
    name: "A Quiet Mystery",
    genres: ["Drama", "Mystery"],
    score: 0.82,
    explanation: "Matches genres in your viewing history: Drama.",
};

const response = (body, ok = true) => ({
    ok,
    json: async () => body,
});

test("recommendation API requests authenticated recommendations and returns safe fields", async () => {
    let request;
    const api = createRecommendationApi(
        async (url, options) => {
            request = { url, options };
            return response({
                success: true,
                recommendations: [{
                    ...recommendation,
                    privateUserId: "must-not-be-returned",
                    videoAsset: { assetKey: "private-asset" },
                }],
            });
        },
        { getItem: (key) => key === "token" ? "test-token" : null }
    );

    const result = await api.getRecommendations();

    assert.equal(
        request.url,
        "http://localhost:5000/api/recommendations?limit=10"
    );
    assert.equal(request.options.method, "GET");
    assert.equal(request.options.headers.Authorization, "Bearer test-token");
    assert.deepEqual(result, [recommendation]);
    assert.doesNotMatch(JSON.stringify(result), /test-token|privateUserId|private-asset/);
});

test("recommendation API validates limit, session, response shape, and API errors", async () => {
    let fetchCalled = false;
    const api = createRecommendationApi(
        async () => {
            fetchCalled = true;
            return response({ success: true, recommendations: [] });
        },
        { getItem: () => null }
    );

    await assert.rejects(api.getRecommendations(21), /limit must be an integer/i);
    await assert.rejects(api.getRecommendations(), /session has expired/i);
    assert.equal(fetchCalled, false);

    const invalidShapeApi = createRecommendationApi(
        async () => response({
            success: true,
            recommendations: [{ ...recommendation, score: 2 }],
        }),
        { getItem: () => "test-token" }
    );
    await assert.rejects(
        invalidShapeApi.getRecommendations(),
        /invalid recommendations/i
    );

    const failingApi = createRecommendationApi(
        async () => response(
            { success: false, message: "Recommendation service unavailable." },
            false
        ),
        { getItem: () => "test-token" }
    );
    await assert.rejects(
        failingApi.getRecommendations(),
        { message: "Recommendation service unavailable." }
    );
});
