import assert from "node:assert/strict";
import { test } from "node:test";
import {
    createViewingDurationTracker,
    hasCompletedActivePlayback,
    isVerifiedTitleVideo,
} from "../src/utils/viewingDurationTracker.js";

const createClock = () => {
    let time = 0;
    return {
        now: () => time,
        advance: (milliseconds) => {
            time += milliseconds;
        },
    };
};

test("tracker accumulates active playback time using monotonic samples", () => {
    const clock = createClock();
    const tracker = createViewingDurationTracker(clock.now);

    tracker.start(0);
    clock.advance(1000);
    assert.equal(tracker.sample(1), 1);
    clock.advance(1000);
    assert.equal(tracker.sample(2), 2);
});

test("duplicate time samples and long unobserved gaps do not add time", () => {
    const clock = createClock();
    const tracker = createViewingDurationTracker(clock.now);

    tracker.start(0);
    clock.advance(500);
    assert.equal(tracker.sample(0), 0);
    clock.advance(2501);
    assert.equal(tracker.sample(3), 0);
    clock.advance(1000);
    assert.equal(tracker.sample(4), 1);
});

test("pause, buffering, seek, and disconnect stop segments without counting jumps", () => {
    const clock = createClock();
    const tracker = createViewingDurationTracker(clock.now);

    tracker.start(0);
    clock.advance(1000);
    tracker.stop(1);
    clock.advance(3000);
    tracker.start(1);
    clock.advance(1000);
    tracker.stop(1);
    clock.advance(2000);
    tracker.start(1);
    clock.advance(500);
    tracker.stop(1.5);

    assert.equal(tracker.watchedSeconds, 1.5);

    tracker.start(1.5);
    clock.advance(500);
    tracker.stop(50);
    tracker.clearSegmentProgress();
    assert.equal(tracker.segmentProgressed, false);
    tracker.start(50);
    clock.advance(1000);
    tracker.stop(51);

    assert.equal(tracker.watchedSeconds, 2.5);
    assert.equal(tracker.segmentProgressed, true);
});

test("tracker counts elapsed playback at the local playback rate", () => {
    const clock = createClock();
    const tracker = createViewingDurationTracker(clock.now);

    tracker.start(0, 2);
    clock.advance(1000);
    tracker.stop(2, 2);

    assert.equal(tracker.watchedSeconds, 1);
});

test("disconnect discards unobserved playback and trackers stay per-user", () => {
    const clock = createClock();
    const firstParticipant = createViewingDurationTracker(clock.now);
    const secondParticipant = createViewingDurationTracker(clock.now);

    firstParticipant.start(0);
    clock.advance(1500);
    firstParticipant.discardSample();
    clock.advance(1000);
    firstParticipant.start(2.5);
    secondParticipant.start(0);
    clock.advance(1000);
    firstParticipant.stop(3.5);

    assert.equal(firstParticipant.watchedSeconds, 1);
    assert.equal(secondParticipant.watchedSeconds, 0);
});

test("saved totals can increase the baseline but never lower it", () => {
    const tracker = createViewingDurationTracker(() => 0);

    tracker.reset(30);
    assert.equal(tracker.setMinimumTotal(20), 30);
    assert.equal(tracker.setMinimumTotal(45), 45);
});

test("demo video is never verified as belonging to a Title", () => {
    const demoVideo = {
        dataset: { titleId: "title-1" },
        getAttribute: () =>
            "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
        currentSrc:
            "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
    };
    const titleVideo = {
        dataset: { titleId: "title-1" },
        getAttribute: () => "/assets/title-1.mp4",
        currentSrc: "http://localhost:5173/assets/title-1.mp4",
    };

    assert.equal(isVerifiedTitleVideo(demoVideo, "title-1"), false);
    assert.equal(isVerifiedTitleVideo(titleVideo, "title-1"), true);
    assert.equal(isVerifiedTitleVideo(titleVideo, "another-title"), false);
});

test("completion requires local playback to reach the end after active progress", () => {
    const video = { ended: true, duration: 100, currentTime: 100 };

    assert.equal(
        hasCompletedActivePlayback(video, { segmentProgressed: false }),
        false
    );
    assert.equal(
        hasCompletedActivePlayback(video, { segmentProgressed: true }),
        true
    );
    assert.equal(
        hasCompletedActivePlayback(
            { ...video, currentTime: 99 },
            { segmentProgressed: true }
        ),
        false
    );
});
