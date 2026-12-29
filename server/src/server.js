
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
require("dotenv").config();

const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const recommendationRoutes = require("./routes/recommendationRoutes");
const watchSpaceRoutes = require("./routes/watchSpaceRoutes");
const { authenticateSocket } = require("./middleware/authMiddleware");
const registerPresenceHandlers = require("./sockets/presenceSocket");
const registerPlaybackHandlers = require("./sockets/playbackSocket");
const registerChatHandlers = require("./sockets/chatSocket");

const app = express();

// Create HTTP server
const httpServer = http.createServer(app);

// Initialize Socket.IO
const io = new Server(httpServer, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"],
    },
});

io.use(authenticateSocket);
const joinWatchSpaceWithPresence = registerPresenceHandlers(io);
registerPlaybackHandlers(io, joinWatchSpaceWithPresence);
registerChatHandlers(io);

// Middleware
app.use(cors());
app.use(express.json());

// Authentication routes
app.use("/api/auth", authRoutes);
app.use("/api/recommendations", recommendationRoutes);
app.use("/api/watch-spaces", watchSpaceRoutes);

// Health check API
app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Netflix AI Watch Spaces API is running",
    });
});

// Socket.IO connection
io.on("connection", (socket) => {
    console.log(`User connected: ${socket.id}`);

    socket.on("disconnect", () => {
        console.log(`User disconnected: ${socket.id}`);
    });
});

// Start server after database connection
const PORT = process.env.PORT || 5000;

const startServer = async () => {
    try {
        await connectDB();

        httpServer.listen(PORT, () => {
            console.log(`Server running on http://localhost:${PORT}`);
            console.log("Socket.IO server is ready");
        });
    } catch (error) {
        console.error("Server startup failed:", error.message);
        process.exit(1);
    }
};

startServer();
