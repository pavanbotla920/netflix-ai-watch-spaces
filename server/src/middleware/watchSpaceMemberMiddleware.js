const mongoose = require("mongoose");
const WatchSpace = require("../models/WatchSpace");
const { isWatchSpaceMember } = require("../utils/watchSpaceMembership");

const requireWatchSpaceMember = async (req, res, next) => {
    const { watchSpaceId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(watchSpaceId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid Watch Space ID.",
        });
    }

    try {
        const watchSpace = await WatchSpace.findById(watchSpaceId);
        if (!watchSpace) {
            return res.status(404).json({
                success: false,
                message: "Watch Space not found.",
            });
        }

        if (!isWatchSpaceMember(watchSpace, req.user.id)) {
            return res.status(403).json({
                success: false,
                message: "You are not a member of this Watch Space.",
            });
        }

        req.watchSpace = watchSpace;
        return next();
    } catch (error) {
        console.error("Watch Space membership check error:", error.name);
        return res.status(500).json({
            success: false,
            message: "Server error while checking Watch Space access.",
        });
    }
};

module.exports = { requireWatchSpaceMember };
