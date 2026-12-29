const MAX_SAMPLE_GAP_MS = 2000;
const MAX_MEDIA_DELTA_TOLERANCE_SECONDS = 0.5;
const DEMO_VIDEO_URL =
    "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4";

const createViewingDurationTracker = (now = () => globalThis.performance.now()) => {
    let watchedSeconds = 0;
    let sample = null;
    let segmentProgressed = false;

    const readMediaTime = (currentTime) =>
        typeof currentTime === "number" &&
        Number.isFinite(currentTime) &&
        currentTime >= 0
            ? currentTime
            : null;

    const start = (currentTime, playbackRate = 1) => {
        const mediaTime = readMediaTime(currentTime);
        if (mediaTime === null) return watchedSeconds;
        if (sample) return update(currentTime, playbackRate);

        segmentProgressed = false;
        sample = { at: now(), mediaTime };
        return watchedSeconds;
    };

    const update = (currentTime, playbackRate = 1) => {
        const mediaTime = readMediaTime(currentTime);
        if (mediaTime === null) {
            sample = null;
            return watchedSeconds;
        }

        const currentSample = { at: now(), mediaTime };
        if (!sample) {
            sample = currentSample;
            return watchedSeconds;
        }

        const elapsedMs = currentSample.at - sample.at;
        const elapsedSeconds = elapsedMs / 1000;
        const mediaDelta = currentSample.mediaTime - sample.mediaTime;
        const validRate =
            typeof playbackRate === "number" &&
            Number.isFinite(playbackRate) &&
            playbackRate > 0;
        const plausibleMediaDelta =
            validRate &&
            mediaDelta > 0 &&
            mediaDelta <=
                elapsedSeconds * playbackRate +
                    MAX_MEDIA_DELTA_TOLERANCE_SECONDS;

        if (
            elapsedMs > 0 &&
            elapsedMs <= MAX_SAMPLE_GAP_MS &&
            plausibleMediaDelta
        ) {
            const activeSeconds = Math.min(elapsedSeconds, mediaDelta / playbackRate);
            watchedSeconds += activeSeconds;
            segmentProgressed ||= activeSeconds > 0;
        }

        sample = currentSample;
        return watchedSeconds;
    };

    return {
        start,
        sample: update,
        stop(currentTime, playbackRate = 1) {
            if (sample) update(currentTime, playbackRate);
            sample = null;
            return watchedSeconds;
        },
        discardSample() {
            sample = null;
            segmentProgressed = false;
        },
        clearSegmentProgress() {
            segmentProgressed = false;
        },
        reset(totalSeconds = 0) {
            watchedSeconds =
                typeof totalSeconds === "number" &&
                Number.isFinite(totalSeconds) &&
                totalSeconds >= 0
                    ? totalSeconds
                    : 0;
            sample = null;
            segmentProgressed = false;
            return watchedSeconds;
        },
        setMinimumTotal(totalSeconds) {
            if (
                typeof totalSeconds === "number" &&
                Number.isFinite(totalSeconds) &&
                totalSeconds >= 0
            ) {
                watchedSeconds = Math.max(watchedSeconds, totalSeconds);
            }
            return watchedSeconds;
        },
        get watchedSeconds() {
            return watchedSeconds;
        },
        get isActive() {
            return sample !== null;
        },
        get segmentProgressed() {
            return segmentProgressed;
        },
    };
};

const isVerifiedTitleVideo = (video, titleId) => {
    if (!video || !titleId || video.dataset?.titleId !== String(titleId)) {
        return false;
    }

    return (
        video.getAttribute("src") !== DEMO_VIDEO_URL &&
        video.currentSrc !== DEMO_VIDEO_URL
    );
};

const hasCompletedActivePlayback = (video, tracker) =>
    Boolean(
        video?.ended &&
            tracker?.segmentProgressed &&
            Number.isFinite(video.duration) &&
            video.currentTime >= video.duration - 0.5
    );

export {
    createViewingDurationTracker,
    hasCompletedActivePlayback,
    isVerifiedTitleVideo,
};
