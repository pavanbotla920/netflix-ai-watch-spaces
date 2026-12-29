const {
    getViewingProgress: loadViewingProgress,
    recordViewingProgress: saveViewingProgress,
    ViewingProgressError,
} = require("../services/viewingProgressService");

const getViewingProgress = async (req, res) => {
    try {
        const progress = await loadViewingProgress({
            watchSpace: req.watchSpace,
            userId: req.user.id,
        });

        return res.status(200).json({
            success: true,
            progress,
        });
    } catch (error) {
        if (error instanceof ViewingProgressError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message,
            });
        }

        console.error("Get viewing progress error:", error.name);
        return res.status(500).json({
            success: false,
            message: "Server error while fetching viewing progress.",
        });
    }
};

const recordViewingProgress = async (req, res) => {
    try {
        const interaction = await saveViewingProgress({
            watchSpace: req.watchSpace,
            userId: req.user.id,
            progress: req.body,
        });

        return res.status(200).json({
            success: true,
            message: "Viewing progress recorded successfully.",
            interaction: {
                titleId: interaction.titleId,
                watchedSeconds: interaction.watchedSeconds,
                completed: interaction.completed,
                ...(interaction.rating !== undefined
                    ? { rating: interaction.rating }
                    : {}),
                lastWatchedAt: interaction.lastWatchedAt,
            },
        });
    } catch (error) {
        if (error instanceof ViewingProgressError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message,
            });
        }

        console.error("Record viewing progress error:", error.name);
        return res.status(500).json({
            success: false,
            message: "Server error while recording viewing progress.",
        });
    }
};

module.exports = { getViewingProgress, recordViewingProgress };
