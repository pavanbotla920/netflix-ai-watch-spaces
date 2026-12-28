
const WatchSpace = require("../models/WatchSpace");
const { isWatchSpaceMember } = require("../utils/watchSpaceMembership");

// Generate a unique invite code
const generateInviteCode = () => {
    const characters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    let code = "";

    for (let i = 0; i < 6; i++) {
        code += characters.charAt(
            Math.floor(Math.random() * characters.length)
        );
    }

    return code;
};

// Create a new Watch Space
const createWatchSpace = async (req, res) => {
    try {
        const {
            roomName,
            titleId,
            maxParticipants,
            aiVerbosity,
            votingEnabled,
        } = req.body;

        // Validate required fields
        if (!roomName || !titleId) {
            return res.status(400).json({
                success: false,
                message: "Room name and title ID are required.",
            });
        }

        // Validate room settings
        if (
            maxParticipants !== undefined &&
            (!Number.isInteger(maxParticipants) ||
                maxParticipants < 2 ||
                maxParticipants > 50)
        ) {
            return res.status(400).json({
                success: false,
                message: "Maximum participants must be between 2 and 50.",
            });
        }

        if (
            aiVerbosity !== undefined &&
            !["minimal", "normal", "chatty"].includes(aiVerbosity)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid AI verbosity setting.",
            });
        }

        if (
            votingEnabled !== undefined &&
            typeof votingEnabled !== "boolean"
        ) {
            return res.status(400).json({
                success: false,
                message: "Voting enabled must be true or false.",
            });
        }

        // Create the Watch Space
        const watchSpace = await WatchSpace.create({
            roomName,
            titleId,
            hostUserId: req.user.id,
            inviteCode: generateInviteCode(),
            participantIds: [req.user.id],
            settings: {
                maxParticipants: maxParticipants ?? 10,
                aiVerbosity: aiVerbosity ?? "normal",
                votingEnabled: votingEnabled ?? false,
            },
        });

        return res.status(201).json({
            success: true,
            message: "Watch Space created successfully.",
            watchSpace: {
                id: watchSpace._id,
                roomName: watchSpace.roomName,
                titleId: watchSpace.titleId,
                hostUserId: watchSpace.hostUserId,
                inviteCode: watchSpace.inviteCode,
                status: watchSpace.status,
                participantCount: watchSpace.participantIds.length,
                settings: watchSpace.settings,
                playback: watchSpace.playback,
                createdAt: watchSpace.createdAt,
            },
        });
    } catch (error) {
        console.error("Create Watch Space error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Server error while creating Watch Space.",
        });
    }
};


// Get available Watch Spaces
const getWatchSpaces = async (req, res) => {
    try {
        const watchSpaces = await WatchSpace.find({
            status: { $in: ["scheduled", "live"] },
            $or: [
                { hostUserId: req.user.id },
                { participantIds: req.user.id },
            ],
        })
            .populate("hostUserId", "name email")
            .select("-inviteCode")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: watchSpaces.length,
            watchSpaces,
        });
    } catch (error) {
        console.error("Get Watch Spaces error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Server error while fetching Watch Spaces.",
        });
    }
};

// Join an existing Watch Space using invite code
const joinWatchSpace = async (req, res) => {
    try {
        const { inviteCode } = req.body;

        // Validate invite code
        if (!inviteCode || typeof inviteCode !== "string") {
            return res.status(400).json({
                success: false,
                message: "Invite code is required.",
            });
        }

        // Find the Watch Space
        const watchSpace = await WatchSpace.findOne({
            inviteCode: inviteCode.trim().toUpperCase(),
        });

        if (!watchSpace) {
            return res.status(404).json({
                success: false,
                message: "Watch Space not found.",
            });
        }

        // Check whether the room has ended
        if (watchSpace.status === "ended") {
            return res.status(400).json({
                success: false,
                message: "This Watch Space has ended.",
            });
        }

        // Check whether user has already joined
        const alreadyJoined = isWatchSpaceMember(watchSpace, req.user.id);

        if (alreadyJoined) {
            return res.status(400).json({
                success: false,
                message: "You have already joined this Watch Space.",
            });
        }

        // Check participant capacity
        if (
            watchSpace.participantIds.length >=
            watchSpace.settings.maxParticipants
        ) {
            return res.status(400).json({
                success: false,
                message: "This Watch Space is full.",
            });
        }

        // Add user to participants
        watchSpace.participantIds.push(req.user.id);
        await watchSpace.save();

        return res.status(200).json({
            success: true,
            message: "Joined Watch Space successfully.",
            watchSpace: {
                id: watchSpace._id,
                roomName: watchSpace.roomName,
                participantCount: watchSpace.participantIds.length,
                status: watchSpace.status,
            },
        });

    } catch (error) {
        console.error("Join Watch Space error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Server error while joining Watch Space.",
        });
    }
};


module.exports = {
    createWatchSpace,
    getWatchSpaces,
    joinWatchSpace,
};