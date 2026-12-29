const API_BASE_URL = "http://localhost:5000";

const createViewingProgressApi = (
    fetchImpl = globalThis.fetch,
    storage
) => {
    const request = async (watchSpaceId, options = {}) => {
        const token = (
            storage ||
            (typeof window !== "undefined" ? window.localStorage : null)
        )?.getItem("token");
        if (!token) {
            throw new Error("Your session has expired. Sign in again to sync viewing progress.");
        }
        if (typeof fetchImpl !== "function") {
            throw new Error("Viewing progress is unavailable in this browser.");
        }

        const response = await fetchImpl(
            `${API_BASE_URL}/api/watch-spaces/${encodeURIComponent(watchSpaceId)}/viewing-progress`,
            {
                ...options,
                headers: {
                    ...(options.body ? { "Content-Type": "application/json" } : {}),
                    Authorization: `Bearer ${token}`,
                },
            }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to sync viewing progress.");
        }
        return data;
    };

    return {
        async get(watchSpaceId) {
            const data = await request(watchSpaceId);
            if (
                !data.progress ||
                typeof data.progress.titleId !== "string" ||
                typeof data.progress.watchedSeconds !== "number" ||
                !Number.isFinite(data.progress.watchedSeconds) ||
                data.progress.watchedSeconds < 0
            ) {
                throw new Error("The server returned invalid viewing progress.");
            }
            return data.progress;
        },
        async save(watchSpaceId, { watchedSeconds, completed = false }) {
            if (
                typeof watchedSeconds !== "number" ||
                !Number.isFinite(watchedSeconds) ||
                watchedSeconds < 0
            ) {
                throw new Error("Watched seconds must be a finite, non-negative number.");
            }
            const data = await request(watchSpaceId, {
                method: "POST",
                body: JSON.stringify({
                    watchedSeconds,
                    ...(completed ? { completed: true } : {}),
                }),
            });
            if (
                !data.interaction ||
                typeof data.interaction.watchedSeconds !== "number" ||
                !Number.isFinite(data.interaction.watchedSeconds) ||
                data.interaction.watchedSeconds < 0
            ) {
                throw new Error("The server returned invalid saved progress.");
            }
            return data.interaction;
        },
    };
};

const viewingProgressApi = createViewingProgressApi();

export { createViewingProgressApi, viewingProgressApi };
