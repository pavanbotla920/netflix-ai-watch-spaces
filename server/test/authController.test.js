const assert = require("node:assert/strict");
const { test } = require("node:test");
const User = require("../src/models/User");
const { loginUser, registerUser } = require("../src/controllers/authController");

const TEST_SECRET = "auth-controller-tests-only";
process.env.JWT_SECRET = TEST_SECRET;

const createResponse = () => ({
    statusCode: 200,
    body: null,
    status(statusCode) {
        this.statusCode = statusCode;
        return this;
    },
    json(body) {
        this.body = body;
        return this;
    },
});

const createStoredUser = async (email, password) => {
    const user = new User({
        name: "Test User",
        email,
        password,
    });

    await User.schema.s.hooks.execPre("save", user);
    return user;
};

const callLogin = async (credentials, foundUser) => {
    const originalFindOne = User.findOne;
    let emailFilter;
    let selectedFields;

    User.findOne = (filter) => {
        emailFilter = filter;
        return {
            select: async (fields) => {
                selectedFields = fields;
                return foundUser;
            },
        };
    };

    const response = createResponse();

    try {
        await loginUser({ body: credentials }, response);
    } finally {
        User.findOne = originalFindOne;
    }

    return { response, emailFilter, selectedFields };
};

test("registration model hashes passwords and normalizes email", async () => {
    const plainPassword = "TestPassword123";
    const user = await createStoredUser("  Test@Example.COM  ", plainPassword);

    assert.equal(user.email, "test@example.com");
    assert.notEqual(user.password, plainPassword);
    assert.equal(await user.comparePassword(plainPassword), true);
});

test("login succeeds for a valid email and password", async () => {
    const password = "TestPassword123";
    const user = await createStoredUser("member@example.com", password);
    const { response, selectedFields } = await callLogin(
        { email: "member@example.com", password },
        user,
    );

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.success, true);
    assert.equal(typeof response.body.token, "string");
    assert.equal(response.body.user.email, "member@example.com");
    assert.equal(selectedFields, "+password");
});

test("login rejects an incorrect password", async () => {
    const user = await createStoredUser("member@example.com", "TestPassword123");
    const { response } = await callLogin(
        { email: "member@example.com", password: "WrongPassword123" },
        user,
    );

    assert.equal(response.statusCode, 401);
    assert.equal(response.body.message, "Invalid email or password");
});

test("login rejects an unknown email", async () => {
    const { response } = await callLogin(
        { email: "missing@example.com", password: "TestPassword123" },
        null,
    );

    assert.equal(response.statusCode, 401);
    assert.equal(response.body.message, "Invalid email or password");
});

test("login normalizes email case and surrounding whitespace", async () => {
    const password = "TestPassword123";
    const user = await createStoredUser("member@example.com", password);
    const { response, emailFilter } = await callLogin(
        { email: "  MEMBER@Example.COM  ", password },
        user,
    );

    assert.deepEqual(emailFilter, { email: "member@example.com" });
    assert.equal(response.statusCode, 200);
});

test("development login diagnostics log only the two result flags", async () => {
    const password = "PrivatePassword123";
    const email = "private@example.com";
    const user = await createStoredUser(email, password);
    const previousNodeEnv = process.env.NODE_ENV;
    const originalInfo = console.info;
    const logEntries = [];
    process.env.NODE_ENV = "development";
    console.info = (...args) => logEntries.push(args);

    try {
        await callLogin({ email, password }, user);
    } finally {
        console.info = originalInfo;
        if (previousNodeEnv === undefined) {
            delete process.env.NODE_ENV;
        } else {
            process.env.NODE_ENV = previousNodeEnv;
        }
    }

    assert.deepEqual(logEntries, [[
        "Login diagnostics:",
        { userFound: true, passwordMatches: true },
    ]]);
    assert.equal(JSON.stringify(logEntries).includes(email), false);
    assert.equal(JSON.stringify(logEntries).includes(password), false);
});

test("registration normalizes email before lookup and create", async () => {
    const originalFindOne = User.findOne;
    const originalCreate = User.create;
    let lookupFilter;
    let createdUser;

    User.findOne = async (filter) => {
        lookupFilter = filter;
        return null;
    };
    User.create = async (fields) => {
        createdUser = fields;
        return {
            ...fields,
            _id: "registration-test-id",
            profilePicture: "",
            role: "viewer",
        };
    };

    const response = createResponse();

    try {
        await registerUser({
            body: {
                name: "  Test User  ",
                email: "  MEMBER@Example.COM  ",
                password: "TestPassword123",
            },
        }, response);
    } finally {
        User.findOne = originalFindOne;
        User.create = originalCreate;
    }

    assert.deepEqual(lookupFilter, { email: "member@example.com" });
    assert.equal(createdUser.email, "member@example.com");
    assert.equal(createdUser.name, "Test User");
    assert.equal(response.statusCode, 201);
});
