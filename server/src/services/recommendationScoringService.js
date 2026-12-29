const CONTENT_WEIGHT = 0.6;
const COLLABORATIVE_WEIGHT = 0.4;
const MIN_SHARED_TITLES = 2;
const SIMILARITY_SHRINKAGE = 2;
const DEFAULT_RECOMMENDATION_LIMIT = 10;
const MAX_RECOMMENDATION_LIMIT = 20;

const normalizeId = (value) =>
    value === undefined || value === null ? "" : String(value).trim().toLowerCase();

const compareText = (left, right) =>
    left < right ? -1 : left > right ? 1 : 0;

const getTitleId = (title) => normalizeId(title?._id ?? title?.id);

const getInteractionTitleId = (interaction) =>
    normalizeId(interaction?.titleId?._id ?? interaction?.titleId);

const normalizeGenres = (genres) => {
    if (!Array.isArray(genres)) return [];

    return [...new Map(
        genres
            .filter((genre) => typeof genre === "string" && genre.trim())
            .map((genre) => [genre.trim().toLowerCase(), genre.trim()])
    )]
        .map(([key, label]) => ({ key, label }))
        .sort((left, right) => compareText(left.key, right.key));
};

const getInteractionAffinity = (interaction, title) => {
    let weightedScore = 0;
    let totalWeight = 0;

    if (
        Number.isFinite(title?.durationSeconds) &&
        title.durationSeconds > 0 &&
        Number.isFinite(interaction.watchedSeconds) &&
        interaction.watchedSeconds >= 0
    ) {
        weightedScore +=
            0.4 * Math.min(interaction.watchedSeconds / title.durationSeconds, 1);
        totalWeight += 0.4;
    }

    if (typeof interaction.completed === "boolean") {
        weightedScore += 0.3 * Number(interaction.completed);
        totalWeight += 0.3;
    }

    if (
        Number.isInteger(interaction.rating) &&
        interaction.rating >= 1 &&
        interaction.rating <= 5
    ) {
        weightedScore += 0.3 * ((interaction.rating - 1) / 4);
        totalWeight += 0.3;
    }

    return totalWeight > 0 ? weightedScore / totalWeight : 0;
};

const buildPublishedTitles = (titles) => {
    const sortedTitles = [...titles].sort((left, right) =>
        compareText(getTitleId(left), getTitleId(right)) ||
        compareText(String(left?.name || ""), String(right?.name || ""))
    );
    const byId = new Map();

    for (const title of sortedTitles) {
        const titleId = getTitleId(title);
        if (
            !titleId ||
            title.isPublished !== true ||
            typeof title.name !== "string" ||
            !title.name.trim() ||
            byId.has(titleId)
        ) {
            continue;
        }
        byId.set(titleId, title);
    }

    return byId;
};

const buildUserHistories = (interactions, titlesById) => {
    const sortedInteractions = [...interactions].sort((left, right) =>
        compareText(normalizeId(left?.userId), normalizeId(right?.userId)) ||
        compareText(getInteractionTitleId(left), getInteractionTitleId(right))
    );
    const histories = new Map();

    for (const interaction of sortedInteractions) {
        const userId = normalizeId(interaction?.userId);
        const titleId = getInteractionTitleId(interaction);
        const title = titlesById.get(titleId);
        if (!userId || !titleId || !title) continue;

        let history = histories.get(userId);
        if (!history) {
            history = new Map();
            histories.set(userId, history);
        }

        const affinity = getInteractionAffinity(interaction, title);
        history.set(titleId, Math.max(history.get(titleId) ?? 0, affinity));
    }

    return histories;
};

const buildGenrePreferences = (history, titlesById) => {
    const totals = new Map();
    const counts = new Map();

    for (const [titleId, affinity] of [...history].sort(([left], [right]) =>
        compareText(left, right)
    )) {
        const title = titlesById.get(titleId);
        for (const { key } of normalizeGenres(title?.genres)) {
            totals.set(key, (totals.get(key) || 0) + affinity);
            counts.set(key, (counts.get(key) || 0) + 1);
        }
    }

    return new Map(
        [...totals]
            .sort(([left], [right]) => compareText(left, right))
            .map(([genre, total]) => [genre, total / counts.get(genre)])
    );
};

const getUserSimilarities = (targetHistory, histories, targetUserId) => {
    const similarities = [];
    const targetNorm = [...targetHistory.values()].reduce(
        (sum, score) => sum + score * score,
        0
    );
    if (targetNorm === 0) return similarities;

    for (const [userId, history] of [...histories].sort(([left], [right]) =>
        compareText(left, right)
    )) {
        if (userId === targetUserId) continue;

        const sharedTitleIds = [...targetHistory.keys()]
            .filter((titleId) => history.has(titleId))
            .sort(compareText);
        if (sharedTitleIds.length < MIN_SHARED_TITLES) continue;

        const userNorm = [...history.values()].reduce(
            (sum, score) => sum + score * score,
            0
        );
        if (userNorm === 0) continue;

        const dotProduct = sharedTitleIds.reduce(
            (sum, titleId) =>
                sum + targetHistory.get(titleId) * history.get(titleId),
            0
        );
        if (dotProduct === 0) continue;

        const cosineSimilarity = dotProduct / Math.sqrt(targetNorm * userNorm);
        const shrinkage =
            sharedTitleIds.length /
            (sharedTitleIds.length + SIMILARITY_SHRINKAGE);
        similarities.push({
            userId,
            history,
            similarity: cosineSimilarity * shrinkage,
        });
    }

    return similarities;
};

const scoreCollaborativeCandidates = (candidateId, similarUsers) => {
    let weightedScore = 0;
    let similarityTotal = 0;

    for (const neighbor of similarUsers) {
        const affinity = neighbor.history.get(candidateId);
        if (affinity === undefined) continue;
        weightedScore += neighbor.similarity * affinity;
        similarityTotal += neighbor.similarity;
    }

    return similarityTotal > 0
        ? weightedScore / similarityTotal
        : null;
};

const createExplanation = (matchedGenres, hasCollaborativeSignal) => {
    const explanations = [];

    if (matchedGenres.length > 0) {
        explanations.push(
            `Matches genres in your viewing history: ${matchedGenres.join(", ")}.`
        );
    }
    if (hasCollaborativeSignal) {
        explanations.push(
            "Viewers with similar interaction patterns engaged with this title."
        );
    }

    return explanations.join(" ");
};

/**
 * Ranks published candidates using a 60/40 content/collaborative blend when
 * both signals exist. If one signal is unavailable, the other is renormalized
 * to 100%. Interaction affinity is a weighted mean of watch fraction (0.4),
 * completion (0.3), and normalized rating (0.3), using available fields only.
 * User similarity is cosine similarity shrunk by sharedTitles/(sharedTitles+2)
 * and requires at least two shared published-title interactions.
 */
const recommendTitles = ({
    userId,
    titles = [],
    interactions = [],
    limit = DEFAULT_RECOMMENDATION_LIMIT,
}) => {
    const targetUserId = normalizeId(userId);
    if (!targetUserId) {
        throw new TypeError("A valid user ID is required.");
    }
    if (!Array.isArray(titles) || !Array.isArray(interactions)) {
        throw new TypeError("Titles and interactions must be arrays.");
    }
    if (
        !Number.isInteger(limit) ||
        limit < 0 ||
        limit > MAX_RECOMMENDATION_LIMIT
    ) {
        throw new RangeError(
            `Recommendation limit must be an integer from 0 to ${MAX_RECOMMENDATION_LIMIT}.`
        );
    }
    if (limit === 0 || titles.length === 0 || interactions.length === 0) {
        return [];
    }

    const titlesById = buildPublishedTitles(titles);
    const histories = buildUserHistories(interactions, titlesById);
    const targetHistory = histories.get(targetUserId);
    if (!targetHistory?.size) return [];

    const genrePreferences = buildGenrePreferences(targetHistory, titlesById);
    const alreadyInteracted = new Set(
        interactions
            .filter(
                (interaction) =>
                    normalizeId(interaction?.userId) === targetUserId
            )
            .map(getInteractionTitleId)
            .filter(Boolean)
    );
    const similarUsers = getUserSimilarities(
        targetHistory,
        histories,
        targetUserId
    );
    const scored = [];

    for (const [titleId, title] of titlesById) {
        if (alreadyInteracted.has(titleId)) continue;

        const genres = normalizeGenres(title.genres);
        const matchingPreferences = genres
            .filter(({ key }) => genrePreferences.has(key))
            .map(({ key, label }) => ({
                key,
                label,
                preference: genrePreferences.get(key),
            }));
        const contentScore =
            matchingPreferences.length > 0
                ? matchingPreferences.reduce(
                    (sum, match) => sum + match.preference,
                    0
                ) / matchingPreferences.length
                : null;
        const collaborativeScore = scoreCollaborativeCandidates(
            titleId,
            similarUsers
        );
        const hasContentSignal = contentScore !== null && contentScore > 0;
        const hasCollaborativeSignal = collaborativeScore !== null;

        if (!hasContentSignal && !hasCollaborativeSignal) continue;

        let combinedScore;
        if (hasContentSignal && hasCollaborativeSignal) {
            combinedScore =
                CONTENT_WEIGHT * contentScore +
                COLLABORATIVE_WEIGHT * collaborativeScore;
        } else {
            combinedScore = hasContentSignal
                ? contentScore
                : collaborativeScore;
        }

        const matchedGenres = matchingPreferences
            .filter(({ preference }) => preference > 0)
            .map(({ key, label }) => ({ key, label }))
            .sort((left, right) => compareText(left.key, right.key))
            .slice(0, 2)
            .map(({ label }) => label);

        scored.push({
            titleId,
            name: title.name.trim(),
            genres: genres.map(({ label }) => label),
            score: Math.round(combinedScore * 1_000_000) / 1_000_000,
            explanation: createExplanation(
                matchedGenres,
                hasCollaborativeSignal
            ),
        });
    }

    return scored
        .sort(
            (left, right) =>
                right.score - left.score ||
                compareText(left.titleId, right.titleId)
        )
        .slice(0, limit);
};

module.exports = {
    recommendTitles,
    MIN_SHARED_TITLES,
};
