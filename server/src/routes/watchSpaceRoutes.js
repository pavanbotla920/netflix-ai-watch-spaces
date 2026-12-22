const express = require("express");
const router = express.Router();

const { protect } = require("../middleware/authMiddleware");

const {
    createWatchSpace,
    getWatchSpaces,
    joinWatchSpace,
} = require("../controllers/watchSpaceController");

// Create a Watch Space
router.post("/", protect, createWatchSpace);

// List available Watch Spaces
router.get("/", protect, getWatchSpaces);

// POST /api/watch-spaces/join - Join using invite code
router.post("/join", protect, joinWatchSpace);


module.exports = router;