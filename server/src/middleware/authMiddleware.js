
const jwt = require("jsonwebtoken");

const verifyToken = (token) => jwt.verify(token, process.env.JWT_SECRET);

// Protect routes using JWT authentication
const protect = (req, res, next) => {
    try {
        let token;

        // Check Authorization header
        if (
            req.headers.authorization &&
            req.headers.authorization.startsWith("Bearer ")
        ) {
            token = req.headers.authorization.split(" ")[1];
        }

        // Check whether token exists
        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Not authorized. No token provided."
            });
        }

        // Verify JWT token
        const decoded = verifyToken(token);

        // Attach user ID to request
        req.user = {
            id: decoded.id
        };

        // Continue to protected route
        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Not authorized. Invalid or expired token."
        });
    }
};

// Authenticate Socket.IO handshakes using the same JWT verification as REST.
const authenticateSocket = (socket, next) => {
    const token = socket.handshake.auth?.token;

    if (typeof token !== "string" || !token) {
        return next(new Error("Not authorized. No token provided."));
    }

    try {
        const decoded = verifyToken(token);

        if (!decoded.id) {
            return next(new Error("Not authorized. Invalid or expired token."));
        }

        socket.data.userId = decoded.id;
        return next();
    } catch {
        return next(new Error("Not authorized. Invalid or expired token."));
    }
};

// Export REST and Socket.IO authentication middleware
module.exports = {
    protect,
    authenticateSocket
};
