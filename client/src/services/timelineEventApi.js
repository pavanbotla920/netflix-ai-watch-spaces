const API_BASE_URL = "http://localhost:5000";

const createTimelineEventApi = (fetchImpl = globalThis.fetch, storage = globalThis.localStorage) => ({
    async createTimelineEvent(watchSpaceId, timelineEvent) {
        const token = storage?.getItem("token");
        if (!token) {
            throw new Error("Your session has expired. Sign in again to add a timeline event.");
        }
        if (typeof fetchImpl !== "function") {
            throw new Error("Timeline event creation is unavailable in this browser.");
        }

        const response = await fetchImpl(
            `${API_BASE_URL}/api/watch-spaces/${encodeURIComponent(watchSpaceId)}/timeline-events`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify(timelineEvent),
            }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to create the timeline event.");
        }

        return data.timelineEvent;
    },
});

export const createTimelineEvent = (watchSpaceId, timelineEvent) =>
    createTimelineEventApi().createTimelineEvent(watchSpaceId, timelineEvent);

export { createTimelineEventApi };
