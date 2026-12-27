const mongoose = require("mongoose");

const timelineEventSchema = new mongoose.Schema(
    {
        watchSpaceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "WatchSpace",
            required: true,
        },
        timestampSeconds: {
            type: Number,
            required: true,
            min: 0,
        },
        title: {
            type: String,
            required: true,
            trim: true,
            maxlength: 120,
        },
        description: {
            type: String,
            required: true,
            trim: true,
            maxlength: 2000,
        },
        category: {
            type: String,
            required: true,
            trim: true,
            maxlength: 50,
        },
    },
    { timestamps: true }
);

timelineEventSchema.index({ watchSpaceId: 1, timestampSeconds: 1 });

const TimelineEvent = mongoose.model("TimelineEvent", timelineEventSchema);

module.exports = TimelineEvent;
