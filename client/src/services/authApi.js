const API_BASE_URL = "http://localhost:5000";

const createAuthApi = (fetchImpl = globalThis.fetch) => {
    const postAuthRequest = async (endpoint, body, failureMessage) => {
        if (typeof fetchImpl !== "function") {
            throw new Error("Authentication is unavailable in this browser.");
        }

        const response = await fetchImpl(`${API_BASE_URL}/api/auth/${endpoint}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        const data = await response.json().catch(() => ({}));

        if (!response.ok || !data.success) {
            throw new Error(data.message || failureMessage);
        }
        if (typeof data.token !== "string" || !data.token) {
            throw new Error("Authentication succeeded, but no access token was returned.");
        }

        return data;
    };

    return {
        signIn: ({ email, password }) =>
            postAuthRequest(
                "login",
                { email, password },
                "We couldn't sign you in. Please try again."
            ),
        register: ({ name, email, password }) =>
            postAuthRequest(
                "register",
                { name, email, password },
                "We couldn't create your account. Please try again."
            ),
    };
};

const authApi = createAuthApi();

export { authApi, createAuthApi };
