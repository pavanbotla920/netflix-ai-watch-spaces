
const mongoose = require("mongoose");
const WatchSpace = require("../models/WatchSpace");

const getRoomName = (watchSpaceId) => `watch-space:${watchSpaceId}`;
const isValidPosition = (positionSeconds) =>
    typeof positionSeconds === "number" &&
    Number.isFinite(positionSeconds) &&
    positionSeconds >= 0;

const getCurrentPosition = (playback, serverTime) => {
    const positionSeconds = isValidPosition(playback.positionSeconds)
        ? playback.positionSeconds
        : 0;

    if (playback.state !== "playing" || !playback.startedAt) {
        return positionSeconds;
    }

    const startedAt = new Date(playback.startedAt).getTime();
    if (!Number.isFinite(startedAt)) return positionSeconds;

    return positionSeconds + Math.max(0, (serverTime - startedAt) / 1000);
};

const getPlaybackSnapshot = (playback, serverTime) => ({
    state: playback.state,
    positionSeconds: getCurrentPosition(playback, serverTime),
});

const registerPlaybackHandlers = (io, joinWatchSpaceWithPresence) => {
    io.on("connection", (socket) => {
        // Join a Watch Space after verifying membership.
        socket.on("watch-space:join", async (data, callback) => {
            try {
                const { watchSpaceId } = data || {};

                if (!mongoose.Types.ObjectId.isValid(watchSpaceId)) {
                    return callback?.({
                        success: false,
                        message: "Invalid Watch Space ID.",
                    });
                }

                const watchSpace = await WatchSpace.findById(watchSpaceId);

                if (!watchSpace || watchSpace.status === "ended") {
                    return callback?.({
                        success: false,
                        message: "Watch Space not found or has ended.",
                    });
                }

                const isMember = watchSpace.participantIds.some(
                    (id) => id.toString() === socket.data.userId
                );

                if (!isMember) {
                    return callback?.({
                        success: false,
                        message: "You are not a member of this Watch Space.",
                    });
                }

                await joinWatchSpaceWithPresence(socket, watchSpaceId);

                const serverTime = Date.now();
                socket.emit("playback:state", {
                    watchSpaceId,
                    playback: getPlaybackSnapshot(watchSpace.playback, serverTime),
                    serverTime,
                });

                return callback?.({
                    success: true,
                    message: "Joined Watch Space successfully.",
                });
            } catch (error) {
                console.error("Watch Space socket join error:", error.message);

                return callback?.({
                    success: false,
                    message: "Unable to join Watch Space.",
                });
            }
        });

        // Only the host can control playback.
        socket.on("playback:control", async (data, callback) => {
            try {
                const { watchSpaceId, action, positionSeconds } = data || {};

                if (!mongoose.Types.ObjectId.isValid(watchSpaceId)) {
                    return callback?.({
                        success: false,
                        message: "Invalid Watch Space ID.",
                    });
                }

                if (!["play", "pause", "seek"].includes(action)) {
                    return callback?.({
                        success: false,
                        message: "Invalid playback action.",
                    });
                }

                if (
                    positionSeconds !== undefined &&
                    !isValidPosition(positionSeconds)
                ) {
                    return callback?.({
                        success: false,
                        message: "Invalid playback position.",
                    });
                }

                if (action === "seek" && positionSeconds === undefined) {
                    return callback?.({
                        success: false,
                        message: "Invalid playback position.",
                    });
                }

                const watchSpace = await WatchSpace.findById(watchSpaceId);

                if (!watchSpace || watchSpace.status === "ended") {
                    return callback?.({
                        success: false,
                        message: "Watch Space not found or has ended.",
                    });
                }

                const userId = socket.data.userId;

                const isMember = watchSpace.participantIds.some(
                    (id) => id.toString() === userId
                );

                if (!isMember) {
                    return callback?.({
                        success: false,
                        message: "You are not a member of this Watch Space.",
                    });
                }

                if (watchSpace.hostUserId.toString() !== userId) {
                    return callback?.({
                        success: false,
                        message: "Only the host can control playback.",
                    });
                }

                const roomName = getRoomName(watchSpaceId);
                if (!socket.rooms?.has(roomName)) {
                    return callback?.({
                        success: false,
                        message: "Join this Watch Space before controlling playback.",
                    });
                }

                const serverTime = Date.now();
                const currentPosition = getCurrentPosition(
                    watchSpace.playback,
                    serverTime
                );

                if (action === "play") {
                    watchSpace.playback.positionSeconds =
                        positionSeconds ?? currentPosition;
                    watchSpace.playback.state = "playing";
                    watchSpace.playback.startedAt = new Date(serverTime);
                    watchSpace.status = "live";
                } else if (action === "pause") {
                    watchSpace.playback.positionSeconds =
                        positionSeconds ?? currentPosition;
                    watchSpace.playback.state = "paused";
                    watchSpace.playback.startedAt = null;
                } else if (action === "seek") {
                    watchSpace.playback.positionSeconds = positionSeconds;
                    if (watchSpace.playback.state === "playing") {
                        watchSpace.playback.startedAt = new Date(serverTime);
                    }
                }

                await watchSpace.save();

                const playbackUpdate = {
                    watchSpaceId,
                    playback: getPlaybackSnapshot(
                        watchSpace.playback,
                        serverTime
                    ),
                    action,
                    updatedBy: userId,
                    serverTime,
                };

                io.to(roomName).emit(
                    "playback:updated",
                    playbackUpdate
                );

                return callback?.({
                    success: true,
                    message: "Playback updated successfully.",
                });
            } catch (error) {
                console.error("Playback control error:", error.message);

                return callback?.({
                    success: false,
                    message: "Unable to update playback.",
                });
            }
        });
    });
};

module.exports = registerPlaybackHandlers;
