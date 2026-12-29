const mongoose = require("mongoose");
const Interaction = require("../models/Interaction");
const Title = require("../models/Title");
const { isWatchSpaceMember } = require("../utils/watchSpaceMembership");

class ViewingProgressError extends Error {
    constructor(statusCode, message) {
        super(message);
        this.name = "ViewingProgressError";
        this.statusCode = statusCode;
    }
}

const validateProgress = (progress) => {
    if (
        !progress ||
        typeof progress.watchedSeconds !== "number" ||
        !Number.isFinite(progress.watchedSeconds) ||
        progress.watchedSeconds < 0
    ) {
        throw new ViewingProgressError(
            400,
            "Watched seconds must be a finite, non-negative number."
        );
    }

    if (progress.completed !== undefined && typeof progress.completed !== "boolean") {
        throw new ViewingProgressError(400, "Completed must be true or false.");
    }

    if (
        progress.rating !== undefined &&
        (!Number.isInteger(progress.rating) ||
            progress.rating < 1 ||
            progress.rating > 5)
    ) {
        throw new ViewingProgressError(400, "Rating must be an integer from 1 to 5.");
    }
};

const validateMembership = (watchSpace, userId) => {
    if (!mongoose.Types.ObjectId.isValid(userId)) {
        throw new ViewingProgressError(401, "Authenticated user is invalid.");
    }

    if (!isWatchSpaceMember(watchSpace, userId)) {
        throw new ViewingProgressError(
            403,
            "You are not a member of this Watch Space."
        );
    }
};

const getPublishedTitle = async (watchSpace) => {
    const titleRef = watchSpace.titleRef;
    if (!mongoose.Types.ObjectId.isValid(titleRef)) {
        throw new ViewingProgressError(
            422,
            "This Watch Space does not have a published Title reference."
        );
    }

    const title = await Title.findById(titleRef)
        .select("isPublished durationSeconds")
        .lean();

    if (
        !title ||
        title.isPublished !== true ||
        !Number.isFinite(title.durationSeconds)
    ) {
        throw new ViewingProgressError(
            422,
            "Viewing progress requires an available published Title with a valid duration."
        );
    }

    return title;
};

const getViewingProgress = async ({ watchSpace, userId }) => {
    validateMembership(watchSpace, userId);

    const title = await getPublishedTitle(watchSpace);
    const interaction = await Interaction.findOne({
        userId,
        titleId: title._id,
    })
        .select("watchedSeconds completed")
        .lean();

    return {
        titleId: String(title._id),
        durationSeconds: title.durationSeconds,
        watchedSeconds: interaction?.watchedSeconds ?? 0,
        completed: interaction?.completed ?? false,
    };
};

const recordViewingProgress = async ({ watchSpace, userId, progress }) => {
    validateMembership(watchSpace, userId);
    validateProgress(progress);

    const title = await getPublishedTitle(watchSpace);
    const titleRef = title._id;
    const fieldsToSet = {
        lastWatchedAt: new Date(),
    };
    if (progress.completed === true) {
        fieldsToSet.completed = true;
    }
    if (progress.rating !== undefined) {
        fieldsToSet.rating = progress.rating;
    }

    return Interaction.findOneAndUpdate(
        { userId, titleId: titleRef },
        {
            $max: { watchedSeconds: progress.watchedSeconds },
            $set: fieldsToSet,
            $setOnInsert: { userId, titleId: titleRef },
        },
        {
            new: true,
            upsert: true,
            runValidators: true,
            setDefaultsOnInsert: true,
        }
    );
};

module.exports = {
    getViewingProgress,
    recordViewingProgress,
    ViewingProgressError,
};
