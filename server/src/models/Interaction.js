const mongoose = require("mongoose");

const areValidCoWatchUsers = function (coWatchUserIds) {
    if (!Array.isArray(coWatchUserIds)) return false;

    const normalizedIds = coWatchUserIds.map(String);
    const userId = this.userId ? String(this.userId) : null;
    return (
        new Set(normalizedIds).size === normalizedIds.length &&
        (!userId || !normalizedIds.includes(userId))
    );
};

const interactionSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        titleId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Title",
            required: true,
        },
        watchedSeconds: {
            type: Number,
            required: true,
            default: 0,
            validate: {
                validator: (watchedSeconds) =>
                    Number.isFinite(watchedSeconds) && watchedSeconds >= 0,
                message: "Watched seconds must be a finite non-negative number.",
            },
        },
        completed: {
            type: Boolean,
            required: true,
            default: false,
        },
        rating: {
            type: Number,
            min: 1,
            max: 5,
            validate: {
                validator: (rating) =>
                    rating === undefined || Number.isInteger(rating),
                message: "Rating must be an integer from 1 to 5.",
            },
        },
        coWatchUserIds: {
            type: [
                {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "User",
                },
            ],
            default: [],
            validate: {
                validator: areValidCoWatchUsers,
                message: "Co-watch users must be unique and cannot include the user.",
            },
        },
        lastWatchedAt: {
            type: Date,
            default: null,
        },
    },
    { timestamps: true }
);

interactionSchema.index(
    { userId: 1, titleId: 1 },
    { unique: true }
);
interactionSchema.index({ titleId: 1, rating: -1 });
interactionSchema.index({ userId: 1, lastWatchedAt: -1 });

const Interaction = mongoose.model("Interaction", interactionSchema);

module.exports = Interaction;
