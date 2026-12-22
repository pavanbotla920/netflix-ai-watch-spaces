
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const app = express();
const watchSpaceRoutes = require("./routes/watchSpaceRoutes");


// Middleware
app.use(cors());
app.use(express.json());


// Authentication routes
app.use("/api/auth", authRoutes);
app.use("/api/watch-spaces", watchSpaceRoutes);


// Health check API
app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "Netflix AI Watch Spaces API is running",
    });
});

// Start server after database connection
const PORT = process.env.PORT || 5000;

const startServer = async () => {
    try {
        await connectDB();

        app.listen(PORT, () => {
            console.log(`Server running on http://localhost:${PORT}`);
        });
    } catch (error) {
        console.error("Server startup failed:", error.message);
        process.exit(1);
    }
};

startServer();

