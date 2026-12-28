const API_BASE_URL = "http://localhost:5000";

export const askContextualQuestion = async (
    watchSpaceId,
    { question, timestampSeconds }
) => {
    const token = localStorage.getItem("token");
    if (!token) {
        throw new Error("Your session has expired. Sign in again to ask a question.");
    }

    const response = await fetch(
        `${API_BASE_URL}/api/watch-spaces/${encodeURIComponent(watchSpaceId)}/qa`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ question, timestampSeconds }),
        }
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to answer your question.");
    }
    if (
        typeof data.answer !== "string" ||
        !Array.isArray(data.citations)
    ) {
        throw new Error("The server returned an invalid Q&A response.");
    }

    return { answer: data.answer, citations: data.citations };
};
