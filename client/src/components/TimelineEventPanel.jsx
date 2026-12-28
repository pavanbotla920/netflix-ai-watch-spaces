import { useRef, useState } from "react";
import { createTimelineEvent } from "../services/timelineEventApi";

const INITIAL_FORM = {
    timestampSeconds: "",
    title: "",
    description: "",
    category: "",
};

function TimelineEventPanel({ watchSpaceId }) {
    const [form, setForm] = useState(INITIAL_FORM);
    const [submitting, setSubmitting] = useState(false);
    const [feedback, setFeedback] = useState(null);
    const submittingRef = useRef(false);

    function updateField(event) {
        const { name, value } = event.target;
        setForm((current) => ({ ...current, [name]: value }));
        setFeedback(null);
    }

    async function submitEvent(event) {
        event.preventDefault();
        if (submittingRef.current || !watchSpaceId) return;

        const timestampSeconds = Number(form.timestampSeconds);
        const title = form.title.trim();
        const description = form.description.trim();
        const category = form.category.trim();
        if (
            form.timestampSeconds.trim() === "" ||
            !Number.isFinite(timestampSeconds) ||
            timestampSeconds < 0 ||
            !title ||
            !description ||
            !category
        ) {
            setFeedback({
                type: "error",
                message: "Enter a non-negative timestamp and complete all event fields.",
            });
            return;
        }

        submittingRef.current = true;
        setSubmitting(true);
        setFeedback(null);
        try {
            await createTimelineEvent(watchSpaceId, {
                timestampSeconds,
                title,
                description,
                category,
            });
            setForm(INITIAL_FORM);
            setFeedback({ type: "success", message: "Timeline event added." });
        } catch (error) {
            setFeedback({
                type: "error",
                message: error.message || "Unable to create the timeline event.",
            });
        } finally {
            submittingRef.current = false;
            setSubmitting(false);
        }
    }

    return (
        <section className="timeline-event-panel" aria-labelledby="timeline-event-heading">
            <div className="timeline-event-heading">
                <div>
                    <p className="section-kicker">LOCAL TESTING</p>
                    <h3 id="timeline-event-heading">Add a timeline event</h3>
                    <p>Attach a moment to this Watch Space for contextual Q&amp;A.</p>
                </div>
            </div>
            <form className="timeline-event-form" onSubmit={submitEvent}>
                <div className="timeline-event-fields">
                    <div className="timeline-event-field">
                        <label htmlFor="timeline-timestamp">Timestamp (seconds)</label>
                        <input
                            id="timeline-timestamp"
                            name="timestampSeconds"
                            type="number"
                            min="0"
                            step="any"
                            value={form.timestampSeconds}
                            onChange={updateField}
                            placeholder="e.g. 142"
                            disabled={submitting}
                            required
                        />
                    </div>
                    <div className="timeline-event-field">
                        <label htmlFor="timeline-category">Category</label>
                        <input
                            id="timeline-category"
                            name="category"
                            value={form.category}
                            onChange={updateField}
                            maxLength={50}
                            placeholder="e.g. Plot point"
                            disabled={submitting}
                            required
                        />
                    </div>
                    <div className="timeline-event-field timeline-event-title-field">
                        <label htmlFor="timeline-title">Title</label>
                        <input
                            id="timeline-title"
                            name="title"
                            value={form.title}
                            onChange={updateField}
                            maxLength={120}
                            placeholder="A short event title"
                            disabled={submitting}
                            required
                        />
                    </div>
                    <div className="timeline-event-field timeline-event-description-field">
                        <label htmlFor="timeline-description">Description</label>
                        <textarea
                            id="timeline-description"
                            name="description"
                            value={form.description}
                            onChange={updateField}
                            maxLength={2000}
                            rows={3}
                            placeholder="What happens at this moment?"
                            disabled={submitting}
                            required
                        />
                    </div>
                </div>
                <div className="timeline-event-form-footer">
                    <span>Timestamp is measured from the start of playback.</span>
                    <button
                        className="primary-button playback-button"
                        type="submit"
                        disabled={submitting || !watchSpaceId}
                    >
                        {submitting ? "Adding…" : "Add event"}
                    </button>
                </div>
            </form>
            {feedback && (
                <p
                    className={`message timeline-event-feedback ${feedback.type === "error" ? "message-error" : "timeline-event-success"}`}
                    role={feedback.type === "error" ? "alert" : "status"}
                    aria-live="polite"
                >
                    {feedback.message}
                </p>
            )}
        </section>
    );
}

export default TimelineEventPanel;
