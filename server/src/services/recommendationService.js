const mongoose = require("mongoose");
const Interaction = require("../models/Interaction");
const Title = require("../models/Title");
const {
    recommendTitles,
    MIN_SHARED_TITLES,
} = require("./recommendationScoringService");

const DEFAULT_RECOMMENDATION_LIMIT = 10;
const MAX_RECOMMENDATION_LIMIT = 20;
const INTERACTION_FIELDS =
    "userId titleId watchedSeconds completed rating";

class RecommendationServiceError extends Error {
    constructor(statusCode, message) {
        super(message);
        this.name = "RecommendationServiceError";
        this.statusCode = statusCode;
    }
}

const normalizeId = (value) => {
    const id = value?._id ?? value;
    return id === undefined || id === null
        ? ""
        : String(id).trim().toLowerCase();
};

const loadLean = (query, fields) => query.select(fields).lean();

const validateRequest = (userId, limit) => {
    if (!mongoose.Types.ObjectId.isValid(userId)) {
        throw new RecommendationServiceError(
            401,
            "Authenticated user is invalid."
        );
    }

    if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > MAX_RECOMMENDATION_LIMIT
    ) {
        throw new RecommendationServiceError(
            400,
            `Recommendation limit must be an integer from 1 to ${MAX_RECOMMENDATION_LIMIT}.`
        );
    }
};

const getPotentialNeighborIds = (sharedTitleInteractions, userId, targetTitleIds) => {
    const sharedTitlesByUser = new Map();
    const targetUserId = normalizeId(userId);

    for (const interaction of sharedTitleInteractions) {
        const neighborId = normalizeId(interaction.userId);
        const titleId = normalizeId(interaction.titleId);
        if (
            !neighborId ||
            neighborId === targetUserId ||
            !targetTitleIds.has(titleId)
        ) {
            continue;
        }

        let sharedTitleIds = sharedTitlesByUser.get(neighborId);
        if (!sharedTitleIds) {
            sharedTitleIds = new Set();
            sharedTitlesByUser.set(neighborId, sharedTitleIds);
        }
        sharedTitleIds.add(titleId);
    }

    return [...sharedTitlesByUser.entries()]
        .filter(([, sharedTitleIds]) => sharedTitleIds.size >= MIN_SHARED_TITLES)
        .map(([neighborId]) => neighborId);
};

const getRecommendations = async ({
    userId,
    limit = DEFAULT_RECOMMENDATION_LIMIT,
}) => {
    validateRequest(userId, limit);

    const titles = await loadLean(
        Title.find({ isPublished: true }),
        "_id name genres durationSeconds isPublished"
    );
    if (titles.length === 0) {
        return recommendTitles({ userId, titles, interactions: [], limit });
    }

    const publishedTitleIds = titles.map((title) => title._id);
    const publishedTitleIdSet = new Set(publishedTitleIds.map(normalizeId));
    const targetInteractions = await loadLean(
        Interaction.find({
            userId,
            titleId: { $in: publishedTitleIds },
        }),
        INTERACTION_FIELDS
    );

    const targetTitleIds = new Set(
        targetInteractions
            .map((interaction) => normalizeId(interaction.titleId))
            .filter((titleId) => publishedTitleIdSet.has(titleId))
    );
    const candidateExists = titles.some(
        (title) => !targetTitleIds.has(normalizeId(title._id))
    );
    if (!candidateExists || targetTitleIds.size < 2) {
        return recommendTitles({
            userId,
            titles,
            interactions: targetInteractions,
            limit,
        });
    }

    const sharedTitleInteractions = await loadLean(
        Interaction.find({
            titleId: { $in: [...targetTitleIds] },
            userId: { $ne: userId },
        }),
        INTERACTION_FIELDS
    );
    const neighborIds = getPotentialNeighborIds(
        sharedTitleInteractions,
        userId,
        targetTitleIds
    );

    if (neighborIds.length === 0) {
        return recommendTitles({
            userId,
            titles,
            interactions: targetInteractions,
            limit,
        });
    }

    const neighborInteractions = await loadLean(
        Interaction.find({
            userId: { $in: neighborIds },
            titleId: { $in: publishedTitleIds },
        }),
        INTERACTION_FIELDS
    );
    const validNeighborIds = new Set(neighborIds);
    const scoringInteractions = [
        ...targetInteractions,
        ...neighborInteractions.filter(
            (interaction) =>
                validNeighborIds.has(normalizeId(interaction.userId)) &&
                publishedTitleIdSet.has(normalizeId(interaction.titleId))
        ),
    ];

    return recommendTitles({
        userId,
        titles,
        interactions: scoringInteractions,
        limit,
    });
};

module.exports = {
    getRecommendations,
    RecommendationServiceError,
};
