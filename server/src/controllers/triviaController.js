const mongoose = require("mongoose");
const TimelineEvent = require("../models/TimelineEvent");
const TriviaQuestion = require("../models/TriviaQuestion");
const User = require("../models/User");
const WatchSpace = require("../models/WatchSpace");
const {
    generateTrivia,
    TriviaGenerationError,
} = require("../services/triviaGenerationService");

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

const isWatchSpaceMember = (watchSpace, userId) =>
    watchSpace.participantIds.some(
        (participantId) => participantId.toString() === String(userId)
    );

const generateWatchSpaceTrivia = async (req, res) => {
    try {
        const watchSpace = await getWatchSpace(req.params.watchSpaceId, res);
        if (!watchSpace) return;

        const user = await User.findById(req.user.id).select("role");
        if (!user) {
            return res.status(401).json({
                success: false,
                message: "User not found.",
            });
        }

        const isOwner =
            watchSpace.hostUserId.toString() === String(req.user.id);
        if (!isOwner && user.role !== "admin") {
            return res.status(403).json({
                success: false,
                message: "Only this Watch Space owner or an admin can generate trivia.",
            });
        }

        const timelineEvents = await TimelineEvent.find({
            watchSpaceId: watchSpace._id,
        })
            .sort({ timestampSeconds: 1, _id: 1 })
            .lean();

        if (timelineEvents.length < 3) {
            return res.status(422).json({
                success: false,
                message: "At least 3 timeline events are required to generate trivia.",
            });
        }

        const questions = await generateTrivia(timelineEvents);
        const triviaQuestions = questions.map((question) => ({
            ...question,
            watchSpaceId: watchSpace._id,
        }));
        const documents = triviaQuestions.map(
            (question) => new TriviaQuestion(question)
        );
        await Promise.all(documents.map((document) => document.validate()));

        const savedQuestions = await TriviaQuestion.insertMany(
            triviaQuestions,
            { ordered: true }
        );

        return res.status(201).json({
            success: true,
            message: "Trivia generated successfully.",
            count: savedQuestions.length,
            triviaQuestions: savedQuestions,
        });
    } catch (error) {
        if (error instanceof TriviaGenerationError) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message,
            });
        }

        console.error("Trivia generation error:", error.name);
        return res.status(500).json({
            success: false,
            message: "Server error while generating trivia.",
        });
    }
};

const getWatchSpaceTrivia = async (req, res) => {
    try {
        const watchSpace = await getWatchSpace(req.params.watchSpaceId, res);
        if (!watchSpace) return;

        if (!isWatchSpaceMember(watchSpace, req.user.id)) {
            return res.status(403).json({
                success: false,
                message: "You are not a member of this Watch Space.",
            });
        }

        const triviaQuestions = await TriviaQuestion.find({
            watchSpaceId: watchSpace._id,
        })
            .sort({ createdAt: -1, _id: -1 })
            .lean();

        return res.status(200).json({
            success: true,
            count: triviaQuestions.length,
            triviaQuestions,
        });
    } catch (error) {
        console.error("Get Watch Space trivia error:", error.name);
        return res.status(500).json({
            success: false,
            message: "Server error while fetching trivia.",
        });
    }
};

module.exports = {
    generateWatchSpaceTrivia,
    getWatchSpaceTrivia,
};
