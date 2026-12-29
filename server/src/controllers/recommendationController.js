const {
    getRecommendations: loadRecommendations,
    RecommendationServiceError,
} = require("../services/recommendationService");

const parseLimit = (rawLimit) => {
    if (rawLimit === undefined) return 10;
    if (typeof rawLimit !== "string" || !/^\d+$/.test(rawLimit)) {
        throw new RecommendationServiceError(
            400,
            "Recommendation limit must be an integer from 1 to 20."
        );
    }

    const limit = Number(rawLimit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20) {
        throw new RecommendationServiceError(
            400,
            "Recommendation limit must be an integer from 1 to 20."
        );
    }
    return limit;
};

const getRecommendations = async (req, res) => {
    try {
        const recommendations = await loadRecommendations({
            userId: req.user.id,
            limit: parseLimit(req.query.limit),
        });

        return res.status(200).json({
            success: true,
            recommendations,
        });
    } catch (error) {
        if (error instanceof RecommendationServiceError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message,
            });
        }

        console.error("Get recommendations error:", error.name);
        return res.status(500).json({
            success: false,
            message: "Server error while fetching recommendations.",
        });
    }
};

module.exports = { getRecommendations };
