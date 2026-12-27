const User = require("../models/User");

const getRoomName = (watchSpaceId) => `watch-space:${watchSpaceId}`;

const registerPresenceHandlers = (io) => {
    const participantsByRoom = new Map();
    const roomsBySocket = new Map();

    const emitPresence = (watchSpaceId, change = null) => {
        const participants = [
            ...(participantsByRoom.get(watchSpaceId)?.values() || []),
        ].map(({ participant }) => participant);

        io.to(getRoomName(watchSpaceId)).emit("presence:updated", {
            watchSpaceId,
            participants,
            change,
        });
    };

    const removeSocketFromRoom = (socketId, watchSpaceId) => {
        const roomParticipants = participantsByRoom.get(watchSpaceId);
        if (!roomParticipants) return;

        let change = null;
        for (const [userId, entry] of roomParticipants) {
            if (!entry.socketIds.delete(socketId)) continue;

            if (entry.socketIds.size === 0) {
                roomParticipants.delete(userId);
                change = { type: "left", participant: entry.participant };
            }
            break;
        }

        if (roomParticipants.size === 0) {
            participantsByRoom.delete(watchSpaceId);
        }
        emitPresence(watchSpaceId, change);
    };

    io.on("connection", (socket) => {
        socket.on("disconnect", () => {
            const watchSpaceIds = roomsBySocket.get(socket.id);
            if (!watchSpaceIds) return;

            for (const watchSpaceId of watchSpaceIds) {
                removeSocketFromRoom(socket.id, watchSpaceId);
            }
            roomsBySocket.delete(socket.id);
        });
    });

    return async (socket, watchSpaceId) => {
        const normalizedWatchSpaceId = String(watchSpaceId);
        const userId = String(socket.data.userId);
        const user = await User.findById(userId).select("name role");
        if (!user) {
            throw new Error("Watch Space participant account was not found.");
        }
        if (socket.connected === false) {
            throw new Error("Socket disconnected before joining Watch Space presence.");
        }

        const roomName = getRoomName(normalizedWatchSpaceId);
        await socket.join(roomName);
        if (socket.connected === false) {
            await socket.leave(roomName);
            throw new Error("Socket disconnected before joining Watch Space presence.");
        }

        let roomParticipants = participantsByRoom.get(normalizedWatchSpaceId);
        if (!roomParticipants) {
            roomParticipants = new Map();
            participantsByRoom.set(normalizedWatchSpaceId, roomParticipants);
        }

        let entry = roomParticipants.get(userId);
        const isNewParticipant = !entry;
        const participant = {
            userId,
            name: user.name,
            role: user.role,
        };

        if (!entry) {
            entry = { participant, socketIds: new Set() };
            roomParticipants.set(userId, entry);
        } else {
            entry.participant = participant;
        }
        entry.socketIds.add(socket.id);

        let socketWatchSpaceIds = roomsBySocket.get(socket.id);
        if (!socketWatchSpaceIds) {
            socketWatchSpaceIds = new Set();
            roomsBySocket.set(socket.id, socketWatchSpaceIds);
        }
        socketWatchSpaceIds.add(normalizedWatchSpaceId);

        emitPresence(
            normalizedWatchSpaceId,
            isNewParticipant ? { type: "joined", participant } : null
        );
    };
};

module.exports = registerPresenceHandlers;
