const assert = require("node:assert/strict");
const { test } = require("node:test");
const jwt = require("jsonwebtoken");
const {
    authenticateSocket,
    protect,
} = require("../src/middleware/authMiddleware");

process.env.JWT_SECRET = "socket-auth-test-secret";

const createSocket = (token) => ({
    handshake: { auth: token === undefined ? {} : { token } },
    data: {},
});

test("rejects a Socket.IO connection without a token", () => {
    const socket = createSocket();

    authenticateSocket(socket, (error) => {
        assert.match(error.message, /No token provided/);
    });

    assert.equal(socket.data.userId, undefined);
});

test("rejects invalid and expired Socket.IO tokens", () => {
    const tokens = [
        "invalid-token",
        jwt.sign(
            { id: "expired-user", exp: Math.floor(Date.now() / 1000) - 1 },
            process.env.JWT_SECRET,
        ),
    ];

    for (const token of tokens) {
        const socket = createSocket(token);

        authenticateSocket(socket, (error) => {
            assert.match(error.message, /Invalid or expired token/);
        });

        assert.equal(socket.data.userId, undefined);
    }
});

test("accepts a valid token and attaches its user ID", () => {
    const token = jwt.sign({ id: "test-user" }, process.env.JWT_SECRET);
    const socket = createSocket(token);

    authenticateSocket(socket, (error) => {
        assert.ifError(error);
    });

    assert.equal(socket.data.userId, "test-user");
});

test("REST authentication still accepts valid tokens", () => {
    const token = jwt.sign({ id: "rest-user" }, process.env.JWT_SECRET);
    const request = { headers: { authorization: `Bearer ${token}` } };

    protect(request, {}, () => {});

    assert.deepEqual(request.user, { id: "rest-user" });
});
