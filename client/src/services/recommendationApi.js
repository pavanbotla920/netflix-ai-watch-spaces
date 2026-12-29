const API_BASE_URL = "http://localhost:5000";
const DEFAULT_RECOMMENDATION_LIMIT = 10;

const isSafeRecommendation = (recommendation) =>
    recommendation &&
    typeof recommendation.titleId === "string" &&
    typeof recommendation.name === "string" &&
    Array.isArray(recommendation.genres) &&
    recommendation.genres.every((genre) => typeof genre === "string") &&
    typeof recommendation.score === "number" &&
    Number.isFinite(recommendation.score) &&
    recommendation.score >= 0 &&
    recommendation.score <= 1 &&
    typeof recommendation.explanation === "string";

const createRecommendationApi = (
    fetchImpl = globalThis.fetch,
    storage
) => ({
    async getRecommendations(limit = DEFAULT_RECOMMENDATION_LIMIT) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
            throw new Error("Recommendation limit must be an integer from 1 to 20.");
        }

        const token = (
            storage ||
            (typeof window !== "undefined" ? window.localStorage : null)
        )?.getItem("token");
        if (!token) {
            throw new Error("Your session has expired. Sign in again to view recommendations.");
        }
        if (typeof fetchImpl !== "function") {
            throw new Error("Recommendations are unavailable in this browser.");
        }

        const response = await fetchImpl(
            `${API_BASE_URL}/api/recommendations?limit=${limit}`,
            {
                method: "GET",
                headers: { Authorization: `Bearer ${token}` },
            }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to load recommendations.");
        }
        if (
            !Array.isArray(data.recommendations) ||
            !data.recommendations.every(isSafeRecommendation)
        ) {
            throw new Error("The server returned invalid recommendations.");
        }

        return data.recommendations.map(
            ({ titleId, name, genres, score, explanation }) => ({
                titleId,
                name,
                genres: [...genres],
                score,
                explanation,
            })
        );
    },
});

const recommendationApi = createRecommendationApi();

export { createRecommendationApi, recommendationApi };
