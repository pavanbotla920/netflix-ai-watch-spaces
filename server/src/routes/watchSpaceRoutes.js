const express = require("express");
const router = express.Router();

const { protect } = require("../middleware/authMiddleware");

const {
    createWatchSpace,
    getWatchSpaces,
    joinWatchSpace,
} = require("../controllers/watchSpaceController");
const {
    createTimelineEvent,
    getTimelineEvents,
} = require("../controllers/timelineEventController");
const {
    generateWatchSpaceTrivia,
    getWatchSpaceTrivia,
} = require("../controllers/triviaController");
const { answerContextualQuestion } = require("../controllers/contextualQaController");
const {
    getViewingProgress,
    recordViewingProgress,
} = require("../controllers/viewingProgressController");
const {
    requireWatchSpaceMember,
} = require("../middleware/watchSpaceMemberMiddleware");

// Create a Watch Space
router.post("/", protect, createWatchSpace);

// List available Watch Spaces
router.get("/", protect, getWatchSpaces);

// POST /api/watch-spaces/join - Join using invite code
router.post("/join", protect, joinWatchSpace);

router.post(
    "/:watchSpaceId/timeline-events",
    protect,
    createTimelineEvent
);
router.get("/:watchSpaceId/timeline-events", protect, getTimelineEvents);

router.post(
    "/:watchSpaceId/trivia/generate",
    protect,
    generateWatchSpaceTrivia
);
router.get("/:watchSpaceId/trivia", protect, getWatchSpaceTrivia);
router.post(
    "/:watchSpaceId/qa",
    protect,
    requireWatchSpaceMember,
    answerContextualQuestion
);
router.post(
    "/:watchSpaceId/viewing-progress",
    protect,
    requireWatchSpaceMember,
    recordViewingProgress
);
router.get(
    "/:watchSpaceId/viewing-progress",
    protect,
    requireWatchSpaceMember,
    getViewingProgress
);

module.exports = router;