const mongoose = require("mongoose");

const triviaQuestionSchema = new mongoose.Schema(
    {
        watchSpaceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "WatchSpace",
            required: true,
        },
        question: {
            type: String,
            required: true,
            trim: true,
            maxlength: 1000,
        },
        choices: {
            type: [String],
            required: true,
            validate: {
                validator: (choices) =>
                    choices.length === 4 &&
                    choices.every((choice) => choice.trim()) &&
                    new Set(choices.map((choice) => choice.trim())).size === 4,
                message: "Each trivia question must have four unique choices.",
            },
        },
        correctAnswer: {
            type: String,
            required: true,
            trim: true,
            validate: {
                validator(value) {
                    return this.choices?.includes(value);
                },
                message: "Correct answer must match one of the choices.",
            },
        },
        explanation: {
            type: String,
            required: true,
            trim: true,
            maxlength: 2000,
        },
        sourceTimelineEventIds: {
            type: [
                {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "TimelineEvent",
                },
            ],
            required: true,
            validate: {
                validator: (eventIds) =>
                    eventIds.length > 0 &&
                    new Set(eventIds.map(String)).size === eventIds.length,
                message: "At least one unique source timeline event is required.",
            },
        },
        timestampSeconds: {
            type: Number,
            required: true,
            min: 0,
        },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

triviaQuestionSchema.index({ watchSpaceId: 1, createdAt: -1 });

const TriviaQuestion = mongoose.model("TriviaQuestion", triviaQuestionSchema);

module.exports = TriviaQuestion;
