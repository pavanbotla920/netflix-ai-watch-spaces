
const jwt = require("jsonwebtoken");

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
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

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

// Export only the protect middleware
module.exports = {
    protect
};
