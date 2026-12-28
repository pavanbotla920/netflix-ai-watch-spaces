const {
    answerWatchSpaceQuestion,
    ContextualQaError,
} = require("../services/contextualQaService");

const answerContextualQuestion = async (req, res) => {
    try {
        const result = await answerWatchSpaceQuestion({
            watchSpaceId: req.watchSpace._id,
            question: req.body?.question,
            timestampSeconds: req.body?.timestampSeconds,
        });

        return res.status(200).json({
            success: true,
            ...result,
        });
    } catch (error) {
        if (error instanceof ContextualQaError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message,
            });
        }

        console.error("Contextual Q&A error:", error.name);
        return res.status(500).json({
            success: false,
            message: "Server error while answering the Watch Space question.",
        });
    }
};

module.exports = { answerContextualQuestion };
