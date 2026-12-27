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

module.exports = router;