const mongoose = require("mongoose");
const ChatMessage = require("../models/ChatMessage");
const User = require("../models/User");
const WatchSpace = require("../models/WatchSpace");
const { isWatchSpaceMember } = require("../utils/watchSpaceMembership");

const MAX_MESSAGE_LENGTH = 500;
const CHAT_HISTORY_LIMIT = 50;
const getRoomName = (watchSpaceId) => `watch-space:${watchSpaceId}`;

const getMemberWatchSpace = async (socket, watchSpaceId) => {
    if (!mongoose.Types.ObjectId.isValid(watchSpaceId)) {
        return { error: "Invalid Watch Space ID." };
    }

    const watchSpace = await WatchSpace.findById(watchSpaceId);
    if (!watchSpace || watchSpace.status === "ended") {
        return { error: "Watch Space not found or has ended." };
    }

    const userId = String(socket.data.userId || "");
    const isMember = isWatchSpaceMember(watchSpace, userId);

    if (!isMember) {
        return { error: "You are not a member of this Watch Space." };
    }

    if (!socket.rooms?.has(getRoomName(watchSpaceId))) {
        return { error: "Join this Watch Space before using chat." };
    }

    return { watchSpace, userId };
};

const toChatMessagePayload = (chatMessage) => ({
    id: String(chatMessage._id),
    watchSpaceId: String(chatMessage.watchSpaceId),
    senderId: String(chatMessage.senderId),
    senderName: chatMessage.senderName,
    message: chatMessage.message,
    createdAt: chatMessage.createdAt,
});

const registerChatHandlers = (io) => {
    io.on("connection", (socket) => {
        socket.on("chat:send", async (data, callback) => {
            try {
                const { watchSpaceId, message } = data || {};
                if (typeof message !== "string" || !message.trim()) {
                    return callback?.({
                        success: false,
                        message: "Enter a message before sending.",
                    });
                }

                const normalizedMessage = message.trim();
                if (normalizedMessage.length > MAX_MESSAGE_LENGTH) {
                    return callback?.({
                        success: false,
                        message: `Messages must be ${MAX_MESSAGE_LENGTH} characters or fewer.`,
                    });
                }

                const access = await getMemberWatchSpace(socket, watchSpaceId);
                if (access.error) {
                    return callback?.({ success: false, message: access.error });
                }

                const sender = await User.findById(access.userId);
                if (!sender) {
                    return callback?.({
                        success: false,
                        message: "Your account could not be found.",
                    });
                }

                const savedMessage = await ChatMessage.create({
                    watchSpaceId: access.watchSpace._id,
                    senderId: access.userId,
                    senderName: sender.name,
                    message: normalizedMessage,
                });
                const chatMessage = toChatMessagePayload(savedMessage);

                io.to(getRoomName(watchSpaceId)).emit("chat:message", {
                    watchSpaceId: String(watchSpaceId),
                    chatMessage,
                });

                return callback?.({
                    success: true,
                    message: "Message sent.",
                });
            } catch (error) {
                console.error("Chat send error:", error.name);
                return callback?.({
                    success: false,
                    message: "Unable to send your message.",
                });
            }
        });

        socket.on("chat:history", async (data, callback) => {
            try {
                const { watchSpaceId } = data || {};
                const access = await getMemberWatchSpace(socket, watchSpaceId);
                if (access.error) {
                    return callback?.({ success: false, message: access.error });
                }

                const messages = await ChatMessage.find({
                    watchSpaceId: access.watchSpace._id,
                })
                    .sort({ createdAt: -1, _id: -1 })
                    .limit(CHAT_HISTORY_LIMIT)
                    .lean();
                const chatMessages = messages
                    .reverse()
                    .map(toChatMessagePayload);

                socket.emit("chat:history", {
                    watchSpaceId: String(watchSpaceId),
                    messages: chatMessages,
                });

                return callback?.({
                    success: true,
                    message: "Chat history loaded.",
                });
            } catch (error) {
                console.error("Chat history error:", error.name);
                return callback?.({
                    success: false,
                    message: "Unable to load chat history.",
                });
            }
        });
    });
};

module.exports = registerChatHandlers;
