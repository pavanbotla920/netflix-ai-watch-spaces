const mongoose = require("mongoose");

const chatMessageSchema = new mongoose.Schema(
    {
        watchSpaceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "WatchSpace",
            required: true,
        },
        senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        senderName: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100,
        },
        message: {
            type: String,
            required: true,
            trim: true,
            maxlength: 500,
        },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

chatMessageSchema.index({ watchSpaceId: 1, createdAt: -1 });

const ChatMessage = mongoose.model("ChatMessage", chatMessageSchema);

module.exports = ChatMessage;
