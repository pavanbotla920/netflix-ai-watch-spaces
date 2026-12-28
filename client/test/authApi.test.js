import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthApi } from "../src/services/authApi.js";

const successfulResponse = (body) => ({
    ok: true,
    json: async () => body,
});

test("sign-in posts credentials and accepts the backend token response", async () => {
    let request;
    const api = createAuthApi(async (url, options) => {
        request = { url, options };
        return successfulResponse({
            success: true,
            token: "test-token",
            user: { id: "user-1", name: "Viewer" },
        });
    });

    const result = await api.signIn({
        email: "viewer@example.com",
        password: "password123",
    });

    assert.equal(request.url, "http://localhost:5000/api/auth/login");
    assert.equal(request.options.method, "POST");
    assert.deepEqual(JSON.parse(request.options.body), {
        email: "viewer@example.com",
        password: "password123",
    });
    assert.equal(result.token, "test-token");
    assert.equal(result.user.id, "user-1");
});

test("registration posts name, email and password to the backend endpoint", async () => {
    let request;
    const api = createAuthApi(async (url, options) => {
        request = { url, options };
        return successfulResponse({
            success: true,
            message: "User registered successfully",
            token: "registered-token",
            user: { id: "user-2", name: "New Viewer" },
        });
    });

    const result = await api.register({
        name: "New Viewer",
        email: "new@example.com",
        password: "password123",
    });

    assert.equal(request.url, "http://localhost:5000/api/auth/register");
    assert.deepEqual(JSON.parse(request.options.body), {
        name: "New Viewer",
        email: "new@example.com",
        password: "password123",
    });
    assert.equal(result.token, "registered-token");
    assert.equal(result.user.id, "user-2");
});

test("backend authentication error messages are surfaced", async () => {
    const api = createAuthApi(async () => ({
        ok: false,
        json: async () => ({
            success: false,
            message: "Email already registered",
        }),
    }));

    await assert.rejects(
        api.register({
            name: "New Viewer",
            email: "existing@example.com",
            password: "password123",
        }),
        { message: "Email already registered" }
    );
});

test("a success response without a token is rejected", async () => {
    const api = createAuthApi(async () =>
        successfulResponse({ success: true, user: { id: "user-3" } })
    );

    await assert.rejects(
        api.signIn({ email: "viewer@example.com", password: "password123" }),
        { message: "Authentication succeeded, but no access token was returned." }
    );
});
