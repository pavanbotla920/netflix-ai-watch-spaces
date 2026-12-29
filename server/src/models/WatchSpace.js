
const mongoose = require("mongoose");

const watchSpaceSchema = new mongoose.Schema(
    {
        roomName: {
            type: String,
            required: [true, "Room name is required"],
            trim: true,
            maxlength: 60,
        },

        titleId: {
            type: String,
            required: [true, "Title ID is required"],
            trim: true,
        },

        titleRef: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Title",
        },

        hostUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        inviteCode: {
            type: String,
            required: true,
            unique: true,
            uppercase: true,
        },

        status: {
            type: String,
            enum: ["scheduled", "live", "ended"],
            default: "scheduled",
        },

        participantIds: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
            },
        ],

        settings: {
            maxParticipants: {
                type: Number,
                default: 10,
                min: 2,
                max: 50,
            },

            aiVerbosity: {
                type: String,
                enum: ["minimal", "normal", "chatty"],
                default: "normal",
            },

            votingEnabled: {
                type: Boolean,
                default: false,
            },
        },

        playback: {
            state: {
                type: String,
                enum: ["playing", "paused"],
                default: "paused",
            },

            positionSeconds: {
                type: Number,
                default: 0,
                min: 0,
            },

            startedAt: {
                type: Date,
                default: null,
            },
        },
    },
    {
        timestamps: true,
    }
);

const WatchSpace = mongoose.model("WatchSpace", watchSpaceSchema);

module.exports = WatchSpace;
