const mongoose = require("mongoose");
const TimelineEvent = require("../models/TimelineEvent");
const User = require("../models/User");
const WatchSpace = require("../models/WatchSpace");

const MAX_TITLE_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_CATEGORY_LENGTH = 50;

const getWatchSpace = async (watchSpaceId, res) => {
    if (!mongoose.Types.ObjectId.isValid(watchSpaceId)) {
        res.status(400).json({
            success: false,
            message: "Invalid Watch Space ID.",
        });
        return null;
    }

    const watchSpace = await WatchSpace.findById(watchSpaceId);
    if (!watchSpace) {
        res.status(404).json({
            success: false,
            message: "Watch Space not found.",
        });
        return null;
    }

    return watchSpace;
};

const validateTimelineEvent = (body) => {
    const { timestampSeconds, title, description, category } = body || {};

    if (
        typeof timestampSeconds !== "number" ||
        !Number.isFinite(timestampSeconds) ||
        timestampSeconds < 0
    ) {
        return "Timestamp must be a finite, non-negative number.";
    }

    const fields = [
        ["title", title, MAX_TITLE_LENGTH],
        ["description", description, MAX_DESCRIPTION_LENGTH],
        ["category", category, MAX_CATEGORY_LENGTH],
    ];

    for (const [name, value, maxLength] of fields) {
        if (typeof value !== "string" || !value.trim()) {
            return `${name} is required.`;
        }
        if (value.trim().length > maxLength) {
            return `${name} must be ${maxLength} characters or fewer.`;
        }
    }

    return null;
};

const createTimelineEvent = async (req, res) => {
    try {
        const validationError = validateTimelineEvent(req.body);
        if (validationError) {
            return res.status(400).json({
                success: false,
                message: validationError,
            });
        }

        const watchSpace = await getWatchSpace(req.params.watchSpaceId, res);
        if (!watchSpace) return;

        const user = await User.findById(req.user.id).select("role");
        if (!user) {
            return res.status(401).json({
                success: false,
                message: "User not found.",
            });
        }

        const isAdmin = user.role === "admin";
        const isWatchSpaceHost =
            watchSpace.hostUserId.toString() === String(req.user.id);
        if (!isAdmin && !isWatchSpaceHost) {
            return res.status(403).json({
                success: false,
                message: "Only this Watch Space host or an admin can upload timeline events.",
            });
        }

        const { timestampSeconds, title, description, category } = req.body;
        const timelineEvent = await TimelineEvent.create({
            watchSpaceId: watchSpace._id,
            timestampSeconds,
            title: title.trim(),
            description: description.trim(),
            category: category.trim(),
        });

        return res.status(201).json({
            success: true,
            message: "Timeline event created successfully.",
            timelineEvent,
        });
    } catch (error) {
        console.error("Create timeline event error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Server error while creating timeline event.",
        });
    }
};

const getTimelineEvents = async (req, res) => {
    try {
        const watchSpace = await getWatchSpace(req.params.watchSpaceId, res);
        if (!watchSpace) return;

        const isMember = watchSpace.participantIds.some(
            (participantId) => participantId.toString() === String(req.user.id)
        );
        if (!isMember) {
            return res.status(403).json({
                success: false,
                message: "You are not a member of this Watch Space.",
            });
        }

        const timelineEvents = await TimelineEvent.find({
            watchSpaceId: watchSpace._id,
        })
            .sort({ timestampSeconds: 1, _id: 1 })
            .lean();

        return res.status(200).json({
            success: true,
            count: timelineEvents.length,
            timelineEvents,
        });
    } catch (error) {
        console.error("Get timeline events error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Server error while fetching timeline events.",
        });
    }
};

module.exports = {
    createTimelineEvent,
    getTimelineEvents,
};
