import { useEffect, useRef, useState } from "react";
import { askContextualQuestion } from "../services/contextualQaApi";

const MAX_QUESTION_LENGTH = 500;

const formatPlaybackTime = (seconds) => {
    if (!Number.isFinite(seconds)) return "0:00";
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
};

function ContextualQaPanel({ watchSpaceId, playbackPosition }) {
    const [question, setQuestion] = useState("");
    const [turns, setTurns] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const requestIdRef = useRef(0);
    const loadingRef = useRef(false);

    useEffect(() => () => {
        requestIdRef.current += 1;
    }, []);

    async function submitQuestion(event) {
        event.preventDefault();
        const submittedQuestion = question.trim();
        if (!submittedQuestion || loadingRef.current || !watchSpaceId) return;

        const requestId = ++requestIdRef.current;
        const timestampSeconds = Number.isFinite(playbackPosition)
            ? Math.max(0, playbackPosition)
            : 0;
        loadingRef.current = true;
        setLoading(true);
        setError("");
        try {
            const result = await askContextualQuestion(watchSpaceId, {
                question: submittedQuestion,
                timestampSeconds,
            });
            if (requestIdRef.current !== requestId) return;

            setTurns((current) => [
                ...current,
                {
                    id: requestId,
                    question: submittedQuestion,
                    timestampSeconds,
                    ...result,
                },
            ]);
            setQuestion("");
        } catch (requestError) {
            if (requestIdRef.current === requestId) {
                setError(requestError.message || "Unable to answer your question.");
            }
        } finally {
            if (requestIdRef.current === requestId) {
                loadingRef.current = false;
                setLoading(false);
            }
        }
    }

    return (
        <section className="qa-panel" aria-labelledby="qa-heading">
            <div className="qa-heading">
                <div>
                    <p className="section-kicker">ASK ABOUT THE STORY</p>
                    <h3 id="qa-heading">Contextual Q&amp;A</h3>
                    <p>Answers use this room’s timeline up to the current playback position.</p>
                </div>
            </div>
            <form className="qa-form" onSubmit={submitQuestion}>
                <label htmlFor="contextual-question">Your question</label>
                <textarea
                    id="contextual-question"
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    maxLength={MAX_QUESTION_LENGTH}
                    rows={3}
                    placeholder="What did Maya find before opening the door?"
                    disabled={loading}
                    required
                />
                <div className="qa-form-footer">
                    <span>{question.length}/{MAX_QUESTION_LENGTH} · at {formatPlaybackTime(playbackPosition)}</span>
                    <button
                        className="primary-button playback-button"
                        type="submit"
                        disabled={loading || !question.trim()}
                    >
                        {loading ? "Thinking…" : "Ask"}
                    </button>
                </div>
            </form>
            {loading && (
                <p className="qa-state" role="status" aria-live="polite">
                    <span className="button-spinner" aria-hidden="true" />
                    Checking the Watch Space timeline…
                </p>
            )}
            {error && <p className="message message-error qa-error" role="alert">{error}</p>}
            {!loading && !error && turns.length === 0 && (
                <p className="qa-empty">
                    Ask a question about events that have happened so far in this Watch Space.
                </p>
            )}
            {turns.length > 0 && (
                <ol className="qa-turns" aria-live="polite">
                    {turns.map((turn) => (
                        <li className="qa-turn" key={turn.id}>
                            <div className="qa-question">
                                <span>At {formatPlaybackTime(turn.timestampSeconds)}</span>
                                <p>{turn.question}</p>
                            </div>
                            <p className="qa-answer">{turn.answer}</p>
                            <div className="qa-citations">
                                <span>Timeline sources</span>
                                <ul>
                                    {turn.citations.map((citation) => (
                                        <li
                                            key={`${turn.id}-${citation.timelineEventId}`}
                                        >
                                            <time>{formatPlaybackTime(citation.timestampSeconds)}</time>
                                            <span>{citation.title}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </li>
                    ))}
                </ol>
            )}
        </section>
    );
}

export default ContextualQaPanel;
