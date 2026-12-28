const isWatchSpaceMember = (watchSpace, userId) => {
    const normalizedUserId = String(userId || "");
    if (!normalizedUserId || !watchSpace) return false;

    const isOwner = String(watchSpace.hostUserId || "") === normalizedUserId;
    const isParticipant = Array.isArray(watchSpace.participantIds) &&
        watchSpace.participantIds.some(
            (participantId) => String(participantId) === normalizedUserId
        );

    return isOwner || isParticipant;
};

module.exports = { isWatchSpaceMember };
