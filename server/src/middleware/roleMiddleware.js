
const User = require("../models/User");

// Check whether the logged-in user has the required role
const authorizeRoles = (...allowedRoles) => {

    return async (req, res, next) => {
        try {
            // Check whether user is authenticated
            if (!req.user || !req.user.id) {
                return res.status(401).json({
                    success: false,
                    message: "Authentication required"
                });
            }

            // Get the user's current role from MongoDB
            const user = await User.findById(req.user.id)
                .select("role");

            if (!user) {
                return res.status(401).json({
                    success: false,
                    message: "User not found"
                });
            }

            // Check whether the user's role is allowed
            if (!allowedRoles.includes(user.role)) {
                return res.status(403).json({
                    success: false,
                    message: "Access forbidden. Insufficient permissions."
                });
            }

            // Attach verified role to request
            req.user.role = user.role;

            // Allow request to continue
            next();

        } catch (error) {
            console.error("Role authorization error:", error.message);

            return res.status(500).json({
                success: false,
                message: "Server error during authorization"
            });
        }
    };
};

module.exports = {
    authorizeRoles
};
